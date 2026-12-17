import { performance } from 'perf_hooks';

export type TDeadlineResult<T> = { isDone: true; value: T } | { isDone: false };

// Waits for the promise at most deadlineMs. A late promise is not cancelled, it only stops being waited for,
// so the caller must handle its late result (or rejection) on its own.
export const withDeadline = <T>(promise: Promise<T>, deadlineMs: number): Promise<TDeadlineResult<T>> => {
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<TDeadlineResult<T>>((resolve) => {
        timer = setTimeout(() => resolve({ isDone: false }), deadlineMs);
    });
    const done = promise.then((value): TDeadlineResult<T> => ({ isDone: true, value }));
    return Promise.race([done, deadline]).finally(() => clearTimeout(timer));
};

// deadline = the request did not finish in time, busy = the request was not sent (too many earlier ones hang)
export type TGuardedResult<T> = { isDone: true; value: T } | { isDone: false; reason: 'deadline' | 'busy' };

// Runs requests with a deadline. A request which does not end is not cancelled, so it can hold a socket -
// while maxPending of them hang, no new request is sent and the resources used by them stay bounded.
// The guard is blocked when it is full and a request is pending for longer than stuckAfterMs - longer than
// any request with its own timeouts can take, so it never ends and only a restart helps.
export class RequestGuard {
    // Start times (monotonic) of the requests which have not ended yet
    private pendingStartTimes = new Set<{ startTime: number }>();

    constructor(readonly deadlineMs: number, private maxPending: number, private stuckAfterMs: number) {}

    getPendingCount() {
        return this.pendingStartTimes.size;
    }

    // No new request is sent until some of the pending ones end
    isFull() {
        return this.pendingStartTimes.size >= this.maxPending;
    }

    // No request can be sent, and it will not change by itself
    isBlocked() {
        if (!this.isFull()) {
            return false;
        }
        const now = performance.now();
        for (const entry of this.pendingStartTimes) {
            if (now - entry.startTime > this.stuckAfterMs) {
                return true;
            }
        }
        return false;
    }

    // A rejection of the request within the deadline is passed to the caller, a later one is ignored.
    // onLateEnd is called when a request which missed the deadline ends at last (in any way).
    async run<T>(request: () => Promise<T>, onLateEnd?: () => void): Promise<TGuardedResult<T>> {
        if (this.isFull()) {
            return { isDone: false, reason: 'busy' };
        }

        const entry = { startTime: performance.now() };
        this.pendingStartTimes.add(entry);
        // A synchronous throw becomes a rejection, so the entry is always removed
        const promise = Promise.resolve().then(request);
        promise.then(
            () => this.pendingStartTimes.delete(entry),
            () => this.pendingStartTimes.delete(entry)
        );
        const result = await withDeadline(promise, this.deadlineMs);
        if (result.isDone) {
            return result;
        }
        if (onLateEnd) {
            promise.then(onLateEnd, onLateEnd);
        }
        return { isDone: false, reason: 'deadline' };
    }

    describe(reason: 'deadline' | 'busy') {
        return reason === 'deadline'
            ? `did not finish within ${Math.round(this.deadlineMs / 100) / 10} s`
            : `not sent, ${this.pendingStartTimes.size} earlier request(s) have not finished yet`;
    }
}
