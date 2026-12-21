export const OWNER_SESSION_TTL_MS = 60 * 60 * 1000;

export const OWNER_RENEWAL_INTERVAL_MS = 10 * 60 * 1000;

export const OWNER_ACTIVITY_WINDOW_MS = 5 * 60 * 1000;

export type OwnerRenewalDecision =
    | { action: "WAIT" }
    | { action: "EXPIRED" }
    | { action: "RENEW"; window: number };

/**
 * Scheduling only.
 *
 * The caller must supply the last verified server deadline.
 * This module never manufactures or extends authorization.
 */
export function evaluateOwnerRenewalWindow(
    now: number,
    verifiedDeadline: number,
    attemptedWindow: number,
    trustedActivity: boolean
): OwnerRenewalDecision {

    if (
        !Number.isFinite(now) ||
        !Number.isFinite(verifiedDeadline) ||
        verifiedDeadline <= now
    ) {
        return { action: "EXPIRED" };
    }

    const lastRenewal =
        verifiedDeadline - OWNER_SESSION_TTL_MS;

    const elapsed = now - lastRenewal;

    if (
        elapsed < OWNER_RENEWAL_INTERVAL_MS ||
        elapsed >= OWNER_SESSION_TTL_MS
    ) {
        return { action: "WAIT" };
    }

    const window = Math.floor(
        elapsed / OWNER_RENEWAL_INTERVAL_MS
    );

    const withinWindow =
        elapsed % OWNER_RENEWAL_INTERVAL_MS;

    if (
        window < 1 ||
        window > 5 ||
        withinWindow >= OWNER_ACTIVITY_WINDOW_MS ||
        attemptedWindow >= window ||
        !trustedActivity
    ) {
        return { action: "WAIT" };
    }

    return {
        action: "RENEW",
        window
    };
}