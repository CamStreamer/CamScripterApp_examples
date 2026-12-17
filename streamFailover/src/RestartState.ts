import * as fs from 'fs';
import * as os from 'os';
import { createHash } from 'crypto';
import { TServerData } from './schema';

// The state is used only by the start right after a self-restart (CamScripter starts the package in about 5 s)
const MAX_AGE_S = 120;

export type TRestartState = {
    consecutiveFails: number;
    consecutiveSuccesses: number;
    requiredBackupState: boolean | null;
};

type TStoredState = TRestartState & {
    // System uptime (boot time clock) - not changed by a step of the wall clock, smaller after a reboot
    savedAtUptimeS: number;
    // Hash of the settings, the state is not used with other settings
    settingsHash: string;
};

const hashSettings = (settings: TServerData) => createHash('sha256').update(JSON.stringify(settings)).digest('hex');

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

// Check counters and the decision about stream B kept across a self-restart, so a restart does not start
// the counting from zero (with a long period or a high threshold, failover would never be reached)
export class RestartState {
    constructor(private filePath: string, private settings: TServerData) {}

    save(state: TRestartState) {
        const stored: TStoredState = {
            ...state,
            savedAtUptimeS: os.uptime(),
            settingsHash: hashSettings(this.settings),
        };
        fs.writeFileSync(this.filePath, JSON.stringify(stored));
    }

    // Reads and removes the saved state, null when there is none or it is too old or from other settings
    load(): TRestartState | null {
        let data: string;
        try {
            data = fs.readFileSync(this.filePath, 'utf8');
        } catch {
            return null;
        }
        try {
            fs.unlinkSync(this.filePath);
        } catch (err) {
            console.error('Remove restart state:', err instanceof Error ? err.message : String(err));
        }

        try {
            const stored = JSON.parse(data) as Partial<Record<keyof TStoredState, unknown>>;
            const ageS = os.uptime() - Number(stored.savedAtUptimeS);
            if (
                !isCount(stored.consecutiveFails) ||
                !isCount(stored.consecutiveSuccesses) ||
                !(typeof stored.requiredBackupState === 'boolean' || stored.requiredBackupState === null) ||
                stored.settingsHash !== hashSettings(this.settings) ||
                !(ageS >= 0 && ageS <= MAX_AGE_S)
            ) {
                return null;
            }
            return {
                consecutiveFails: stored.consecutiveFails,
                consecutiveSuccesses: stored.consecutiveSuccesses,
                requiredBackupState: stored.requiredBackupState,
            };
        } catch {
            return null;
        }
    }
}
