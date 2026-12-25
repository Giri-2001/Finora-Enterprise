// PAISARULE T6-R7-I
// Refresh timing is based on verified server time.
// Device wall clock is never a financial date authority.

export const REMINDER_REFRESH_INTERVAL_MS = 60000;

export function reminderRefreshDelay(
    serverTimestampMs: number,
    nextMidnightMs: number,
    elapsedMs: number
): number {
    if (
        !Number.isSafeInteger(serverTimestampMs) ||
        serverTimestampMs <= 0 ||
        !Number.isSafeInteger(nextMidnightMs) ||
        nextMidnightMs <= serverTimestampMs ||
        nextMidnightMs - serverTimestampMs > 86400000 ||
        !Number.isFinite(elapsedMs) ||
        elapsedMs < 0
    ) {
        throw new Error("REMINDER_INVALID_REFRESH_AUTHORITY");
    }

    const remaining =
        nextMidnightMs - serverTimestampMs - elapsedMs;

    return Math.max(
        250,
        Math.min(
            REMINDER_REFRESH_INTERVAL_MS,
            Math.ceil(remaining)
        )
    );
}

export function createReminderRefreshGate() {
    let active = true;
    let pending = false;
    let queued = false;

    return {
        begin(): boolean {
            if (!active) return false;

            if (pending) {
                queued = true;
                return false;
            }

            pending = true;
            return true;
        },

        finish(): boolean {
            if (!active || !pending) return false;

            pending = false;

            const refreshAgain = queued;
            queued = false;

            return refreshAgain;
        },

        dispose(): void {
            active = false;
            pending = false;
            queued = false;
        },

        isActive(): boolean {
            return active;
        }
    };
}