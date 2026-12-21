"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OWNER_ACTIVITY_WINDOW_MS = exports.OWNER_RENEWAL_INTERVAL_MS = exports.OWNER_SESSION_TTL_MS = void 0;
exports.evaluateOwnerRenewalWindow = evaluateOwnerRenewalWindow;
exports.OWNER_SESSION_TTL_MS = 60 * 60 * 1000;
exports.OWNER_RENEWAL_INTERVAL_MS = 10 * 60 * 1000;
exports.OWNER_ACTIVITY_WINDOW_MS = 5 * 60 * 1000;
/**
 * Scheduling only.
 *
 * The caller must supply the last verified server deadline.
 * This module never manufactures or extends authorization.
 */
function evaluateOwnerRenewalWindow(now, verifiedDeadline, attemptedWindow, trustedActivity) {
    if (!Number.isFinite(now) ||
        !Number.isFinite(verifiedDeadline) ||
        verifiedDeadline <= now) {
        return { action: "EXPIRED" };
    }
    const lastRenewal = verifiedDeadline - exports.OWNER_SESSION_TTL_MS;
    const elapsed = now - lastRenewal;
    if (elapsed < exports.OWNER_RENEWAL_INTERVAL_MS ||
        elapsed >= exports.OWNER_SESSION_TTL_MS) {
        return { action: "WAIT" };
    }
    const window = Math.floor(elapsed / exports.OWNER_RENEWAL_INTERVAL_MS);
    const withinWindow = elapsed % exports.OWNER_RENEWAL_INTERVAL_MS;
    if (window < 1 ||
        window > 5 ||
        withinWindow >= exports.OWNER_ACTIVITY_WINDOW_MS ||
        attemptedWindow >= window ||
        !trustedActivity) {
        return { action: "WAIT" };
    }
    return {
        action: "RENEW",
        window
    };
}
