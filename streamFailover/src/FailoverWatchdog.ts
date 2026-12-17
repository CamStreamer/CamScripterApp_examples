import { promisify } from 'util';
import { performance } from 'perf_hooks';
import { RemoteCamera } from './RemoteCamera';
import { LocalCamStreamer, MAX_ATTEMPTS_PER_CALL, READ_TIMEOUT_MS, REQUEST_TIMEOUT_MS } from './LocalCamStreamer';
import { TCheckResult, TServerData, TStatus } from './schema';
import { RequestGuard } from './deadline';
import { RestartState } from './RestartState';

const setTimeoutPromise = promisify(setTimeout);

// Every request has its own timeout, the deadlines below only guard against a request which never ends
const DEADLINE_MARGIN_MS = 5000;
const HEARTBEAT_PERIOD_MS = 60 * 60 * 1000;
// A request pending for longer is stuck (at least, see the guards) - requests end within their timeouts
const STUCK_REQUEST_AFTER_MS = 60 * 1000;
const READ_DEADLINE_MARGIN_MS = 1000;
// The watchdog which does not work for this long exits, CamScripter starts the package again (in about 5 s).
// The state of stream B in CamStreamer is kept, the check counters and the decision are kept in RestartState.
const SELF_CHECK_PERIOD_MS = 30 * 1000;
const RESTART_AFTER_MS = 5 * 60 * 1000;
// Requests which did not end and are still waited for, more of them are not sent
const MAX_PENDING_REQUESTS = 5;
// Writes to camera B in one tick: active and enabled
const MAX_LOCAL_WRITES_PER_TICK = 2;
// Only one read of stream B at a time - while it hangs, the state is unknown and the write is not delayed by it
const MAX_PENDING_READS = 1;

// Monotonic time for all durations - a step of the wall clock (e.g. by NTP) must not stretch the wait
// for the next check or hide that the last check is old
const monotonicNow = () => performance.now();

const formatSeconds = (ms: number) => `${Math.round(ms / 100) / 10} s`;
const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

// A request which did not finish within its deadline, or was not sent while earlier ones are pending
class NotFinishedError extends Error {}

// Periodically checks camera A and enables stream B when camera A is unavailable
export class FailoverWatchdog {
    private remoteCamera: RemoteCamera;
    private localCamStreamer: LocalCamStreamer;
    private running = false;

    // time = wall clock, only for display
    private lastCheck: (TCheckResult & { time: number }) | null = null;
    private lastCheckMonotonicTime: number | null = null;
    private consecutiveFails = 0;
    private consecutiveSuccesses = 0;
    // Real state of stream B in CamStreamer (enabled && active), null = unknown
    private backupStreamEnabled: boolean | null = null;
    // Required state of stream B, null = no decision yet (thresholds not reached since start)
    private requiredBackupState: boolean | null = null;
    // Last state of stream B confirmed by a successful read or write, null = not known (a write failed, or a write
    // which missed its deadline may have changed it). While the state cannot be read, the required state is
    // written only when it differs from this one, not again on every tick.
    private lastKnownBackupState: boolean | null = null;
    // Incremented when a write which missed its deadline ends - a write sequence running meanwhile does not know
    // the state it leaves
    private lateWriteEndCount = 0;
    // Last logged errors of stream B control, a repeated error is not logged again on every tick
    private lastLocalErrors: Record<'read' | 'write', string | null> = { read: null, write: null };
    private lastTickError: string | null = null;

    // Camera A check which does not finish in time is counted as failed
    private remoteGuard: RequestGuard;
    // Stream B call which does not finish in time is a failed read / write of stream B.
    // Separate guards, so reads which hang do not block the writes failover depends on.
    private localReadGuard: RequestGuard;
    private localWriteGuard: RequestGuard;

    // The last check is older than this - the watchdog is not working
    private staleAfterMs: number;
    private startMonotonicTime = monotonicNow();
    private lastRemoteProblem: string | null = null;

    private heartbeatTimer: NodeJS.Timeout | undefined;
    private selfCheckTimer: NodeJS.Timeout | undefined;
    // Since when (monotonic) the watchdog does not work, null = it works
    private notWorkingSince: number | null = null;
    // Statistics since the last heartbeat
    private heartbeatStats = FailoverWatchdog.createHeartbeatStats();

    constructor(private settings: TServerData, private restartState?: RestartState) {
        const timeoutMs = settings.check.timeout_s * 1000;
        this.remoteCamera = new RemoteCamera(settings.remote_camera, timeoutMs);
        this.localCamStreamer = new LocalCamStreamer(settings.local_camera, settings.stream_id);
        // A check counts as failed after the timeout. The stuck threshold has a margin of two timeouts, the library
        // retries a request once on a digest challenge (not expected with the Bearer token of the cloud)
        this.remoteGuard = new RequestGuard(
            timeoutMs + DEADLINE_MARGIN_MS,
            MAX_PENDING_REQUESTS,
            Math.max(STUCK_REQUEST_AFTER_MS, MAX_ATTEMPTS_PER_CALL * timeoutMs + DEADLINE_MARGIN_MS)
        );
        // A read only informs, so it is not waited for long - the state is unknown then and the required state
        // is written anyway (once). A write gets the full time of both digest attempts.
        // Reads never block failover, so they are never reported as blocked and never cause a restart
        this.localReadGuard = new RequestGuard(
            MAX_ATTEMPTS_PER_CALL * READ_TIMEOUT_MS + READ_DEADLINE_MARGIN_MS,
            MAX_PENDING_READS,
            Infinity
        );
        this.localWriteGuard = new RequestGuard(
            MAX_ATTEMPTS_PER_CALL * REQUEST_TIMEOUT_MS + DEADLINE_MARGIN_MS,
            MAX_PENDING_REQUESTS,
            STUCK_REQUEST_AFTER_MS
        );
        // Every step of a tick ends within its deadline, so a tick cannot take longer than their sum
        const maxTickMs =
            this.remoteGuard.deadlineMs +
            this.localReadGuard.deadlineMs +
            MAX_LOCAL_WRITES_PER_TICK * this.localWriteGuard.deadlineMs;
        // The longest regular gap between two checks is a whole tick plus the wait for the next one
        this.staleAfterMs = maxTickMs + settings.check.period_s * 1000 + DEADLINE_MARGIN_MS;
    }

    private static createHeartbeatStats() {
        return { checks: 0, online: 0, failed: 0, configErrors: 0 };
    }

    start() {
        console.log(
            `Watchdog started: camera A ${this.remoteCamera.getHost()}` +
                (this.settings.remote_camera.stream_id.trim() !== ''
                    ? ` (stream ${this.settings.remote_camera.stream_id.trim()})`
                    : '') +
                `, stream B ${this.settings.stream_id}, ` +
                `period ${this.settings.check.period_s} s, timeout ${this.settings.check.timeout_s} s, ` +
                `start after ${this.settings.check.fails_to_start} fails, stop after ${this.settings.check.successes_to_stop} successes`
        );
        this.restoreState();
        this.running = true;
        this.startMonotonicTime = monotonicNow();
        void this.loop();
        // Independent of the loop, so a stuck loop shows up in the log too
        this.heartbeatTimer = setInterval(() => this.logHeartbeat(), HEARTBEAT_PERIOD_MS);
        this.selfCheckTimer = setInterval(() => this.selfCheck(), SELF_CHECK_PERIOD_MS);
    }

    stop() {
        this.running = false;
        clearInterval(this.heartbeatTimer);
        clearInterval(this.selfCheckTimer);
    }

    getStatus(): TStatus {
        const lastCheckAgeMs =
            this.lastCheckMonotonicTime !== null ? monotonicNow() - this.lastCheckMonotonicTime : null;
        return {
            configured: true,
            lastCheck: this.lastCheck,
            lastCheckAgeS: lastCheckAgeMs !== null ? Math.round(lastCheckAgeMs / 1000) : null,
            // Without any check, the time since the start counts
            isStale: (lastCheckAgeMs ?? monotonicNow() - this.startMonotonicTime) > this.staleAfterMs,
            hasBlockedRequests: this.remoteGuard.isBlocked() || this.localWriteGuard.isBlocked(),
            consecutiveFails: this.consecutiveFails,
            consecutiveSuccesses: this.consecutiveSuccesses,
            backupStreamEnabled: this.backupStreamEnabled,
        };
    }

    // Every request of a tick has its own deadline (see the guards), so a request which never ends
    // cannot stop the loop - stream B would never be started then
    private async loop() {
        while (this.running) {
            const startTime = monotonicNow();
            try {
                await this.tick();
                this.lastTickError = null;
            } catch (err) {
                // Not expected (the steps handle their errors), but a repeated one is not logged on every tick
                const message = errorMessage(err);
                if (message !== this.lastTickError) {
                    console.error(`Watchdog tick: ${message} (repeated errors are not logged)`);
                    this.lastTickError = message;
                }
            }
            const elapsedMs = monotonicNow() - startTime;
            await setTimeoutPromise(Math.max(0, this.settings.check.period_s * 1000 - elapsedMs));
        }
    }

    // After a self-restart, the counting goes on - otherwise a restart which comes before the threshold is reached
    // (with a long period or a high threshold) would prevent failover for good
    private restoreState() {
        const state = this.restartState?.load() ?? null;
        if (state === null) {
            return;
        }
        this.consecutiveFails = state.consecutiveFails;
        this.consecutiveSuccesses = state.consecutiveSuccesses;
        this.requiredBackupState = state.requiredBackupState;
        console.log(
            `State restored after the self-restart: ${state.consecutiveFails} failed, ` +
                `${state.consecutiveSuccesses} successful checks, stream B ` +
                (state.requiredBackupState === null
                    ? 'not decided'
                    : state.requiredBackupState
                    ? 'required'
                    : 'not required')
        );
    }

    private async tick() {
        const result = await this.checkRemoteCamera();
        this.processCheckResult(result);
        await this.syncBackupStream();
    }

    // Camera A which does not respond within the deadline is unavailable, even if its request never ends.
    // RemoteCamera.check() does not reject, it reports errors in its result.
    private async checkRemoteCamera(): Promise<TCheckResult> {
        const result = await this.remoteGuard.run(() => this.remoteCamera.check());
        if (result.isDone) {
            if (this.lastRemoteProblem !== null) {
                console.log('Camera A check finishes in time again');
                this.lastRemoteProblem = null;
            }
            return result.value;
        }

        const message = `Check ${this.remoteGuard.describe(result.reason)}`;
        if (this.lastRemoteProblem !== message) {
            console.error(`Camera A: ${message} (repeated errors are not logged)`);
            this.lastRemoteProblem = message;
        }
        return { state: 'offline', message };
    }

    private processCheckResult(result: TCheckResult) {
        // Log state changes, and reason changes too unless camera A is offline (offline reasons can vary on every check)
        if (
            this.lastCheck?.state !== result.state ||
            (result.state !== 'offline' && this.lastCheck.message !== result.message)
        ) {
            console.log(`Camera A is ${result.state}: ${result.message}`);
        }
        this.lastCheck = { ...result, time: Date.now() };
        this.lastCheckMonotonicTime = monotonicNow();
        this.heartbeatStats.checks++;

        if (result.state === 'online') {
            this.consecutiveSuccesses++;
            this.consecutiveFails = 0;
            this.heartbeatStats.online++;
        } else if (result.state === 'offline' || result.state === 'stream_off') {
            // Camera A is unavailable or its stream is not running - stream B must cover it
            this.consecutiveFails++;
            this.consecutiveSuccesses = 0;
            this.heartbeatStats.failed++;
        } else {
            // Configuration error - keep stream B as it is
            this.heartbeatStats.configErrors++;
            this.consecutiveFails = 0;
            this.consecutiveSuccesses = 0;
        }

        if (this.consecutiveFails >= this.settings.check.fails_to_start && this.requiredBackupState !== true) {
            console.log(`Camera A not streaming for ${this.consecutiveFails} checks, stream B is required`);
            this.requiredBackupState = true;
        } else if (
            this.consecutiveSuccesses >= this.settings.check.successes_to_stop &&
            this.requiredBackupState !== false
        ) {
            console.log(`Camera A streaming for ${this.consecutiveSuccesses} checks, stream B is not required`);
            this.requiredBackupState = false;
        }
    }

    // Keeps the real state of stream B equal to the required one, retried on every tick
    private async syncBackupStream() {
        try {
            const lateWriteEndCount = this.lateWriteEndCount;
            const result = await this.localReadGuard.run(() => this.localCamStreamer.isStreamOn());
            if (!result.isDone) {
                // A read which does not end must not block the write below, failover depends on it
                throw new NotFinishedError(this.localReadGuard.describe(result.reason));
            }
            if (lateWriteEndCount !== this.lateWriteEndCount) {
                // The read may have got the state from before the late write landed
                throw new Error('a late write ended during the read, the state is not known');
            }
            this.backupStreamEnabled = result.value;
            this.lastKnownBackupState = result.value;
            this.clearLocalError('read', 'Stream B state is readable again');
        } catch (err) {
            // Unknown state - the required state is (re)sent below
            this.backupStreamEnabled = null;
            this.logLocalError('read', 'Read stream B state', err);
        }

        if (
            this.requiredBackupState === null ||
            this.requiredBackupState === this.backupStreamEnabled ||
            // State unknown, but known from earlier - writing it again on every tick could disturb the stream
            (this.backupStreamEnabled === null && this.requiredBackupState === this.lastKnownBackupState)
        ) {
            if (this.backupStreamEnabled !== null) {
                // Stream B is in the required state, a future write error should be logged again
                this.lastLocalErrors.write = null;
            }
            return;
        }

        const requiredState = this.requiredBackupState;
        // Set again only when this write succeeds - a failed (or timed out) write may still have changed
        // stream B, so the earlier known state is no longer valid
        this.lastKnownBackupState = null;
        const lateWriteEndCount = this.lateWriteEndCount;
        const writes: [string, () => Promise<void>][] = requiredState
            ? [
                  ['active', () => this.localCamStreamer.setActive()],
                  ['enable', () => this.localCamStreamer.setEnabled(true)],
              ]
            : [['disable', () => this.localCamStreamer.setEnabled(false)]];
        try {
            for (const [name, write] of writes) {
                // A write which lands late may override a newer one, so the state must be written again
                const result = await this.localWriteGuard.run(write, () => {
                    this.lastKnownBackupState = null;
                    this.lateWriteEndCount++;
                });
                if (!result.isDone) {
                    throw new NotFinishedError(`${name} write ${this.localWriteGuard.describe(result.reason)}`);
                }
            }
            // A late write which ended meanwhile may have landed after this one, the state is not known then
            this.lastKnownBackupState = lateWriteEndCount === this.lateWriteEndCount ? requiredState : null;
            this.backupStreamEnabled = this.lastKnownBackupState;
            this.lastLocalErrors.write = null;
            console.log(`Stream B ${requiredState ? 'enabled' : 'disabled'}`);
        } catch (err) {
            // A failed write may have changed stream B (e.g. active set, enable failed)
            this.backupStreamEnabled = null;
            this.logLocalError('write', `${requiredState ? 'Enable' : 'Disable'} stream B`, err);
        }
    }

    // Stuck requests are not cancelled and can block their kind of requests for good, and a stale state means
    // the loop does not run - only a new process fixes that. The restart is done only when something is really
    // blocked, not for a single hung request.
    private selfCheck() {
        const status = this.getStatus();
        const problem = status.isStale
            ? 'camera A is not being checked'
            : status.hasBlockedRequests
            ? 'requests to the cameras do not finish'
            : null;
        if (problem === null) {
            if (this.notWorkingSince !== null) {
                console.log('Watchdog works again');
                this.notWorkingSince = null;
            }
            return;
        }

        if (this.notWorkingSince === null) {
            console.error(
                `Watchdog does not work: ${problem}, the package is restarted if it lasts ` +
                    `${formatSeconds(RESTART_AFTER_MS)}`
            );
            this.notWorkingSince = monotonicNow();
            return;
        }

        const notWorkingMs = monotonicNow() - this.notWorkingSince;
        if (notWorkingMs < RESTART_AFTER_MS) {
            return;
        }
        console.error(`Watchdog does not work for ${formatSeconds(notWorkingMs)}: ${problem}, exiting`);
        try {
            // Blocked camera A checks still count as failed - the counting goes on after the restart
            this.restartState?.save({
                consecutiveFails: this.consecutiveFails,
                consecutiveSuccesses: this.consecutiveSuccesses,
                requiredBackupState: this.requiredBackupState,
            });
        } catch (err) {
            console.error('Save restart state:', errorMessage(err));
        }
        process.exit(1);
    }

    // Periodic summary, so the log shows that the watchdog works even when nothing changes
    private logHeartbeat() {
        const stats = this.heartbeatStats;
        this.heartbeatStats = FailoverWatchdog.createHeartbeatStats();

        const status = this.getStatus();
        const streamB =
            status.backupStreamEnabled === null ? 'unknown' : status.backupStreamEnabled ? 'enabled' : 'disabled';
        const lastCheck =
            this.lastCheck === null
                ? 'no check finished yet'
                : `last check ${status.lastCheckAgeS} s ago: camera A ${this.lastCheck.state} (${this.lastCheck.message})`;
        const message =
            `Heartbeat: ${lastCheck}, stream B ${streamB}, last hour: ${stats.checks} checks ` +
            `(${stats.online} online, ${stats.failed} failed, ${stats.configErrors} config errors), ` +
            `requests not finished: ` +
            `camera A ${this.remoteGuard.getPendingCount()}, ` +
            `stream B read ${this.localReadGuard.getPendingCount()}, write ${this.localWriteGuard.getPendingCount()}`;

        if (status.isStale) {
            console.error(`${message} - the watchdog is not checking camera A`);
        } else {
            console.log(message);
        }
    }

    private logLocalError(type: 'read' | 'write', context: string, err: unknown) {
        const message = `${context}: ${errorMessage(err)}`;
        // Requests which do not finish alternate between "did not finish" and "not sent", they are one error
        const key = err instanceof NotFinishedError ? `${context}: not finished` : message;
        if (this.lastLocalErrors[type] !== key) {
            console.error(`${message} (repeated errors are not logged)`);
            this.lastLocalErrors[type] = key;
        }
    }

    private clearLocalError(type: 'read' | 'write', recoveryMessage: string) {
        if (this.lastLocalErrors[type] !== null) {
            console.log(recoveryMessage);
            this.lastLocalErrors[type] = null;
        }
    }
}
