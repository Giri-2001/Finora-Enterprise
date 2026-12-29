"use strict";

const {
    randomInt,
    randomBytes,
    createHmac,
    timingSafeEqual
} = require("node:crypto");

const OTP_VALIDITY_MS = 600000;
const RESEND_COOLDOWN_MS = 60000;
const RATE_WINDOW_MS = 3600000;
const MAX_SENDS = 5;
const MAX_ATTEMPTS = 5;

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const CUSTOMER_ID = /^PAISA-CUS-(?!000000$)\d{6}$/;

function subject(scope, customerId) {
    if (
        scope?.role !== "OWNER" ||
        !UUID.test(scope.ownerId || "") ||
        !UUID.test(scope.businessId || "") ||
        !UUID.test(scope.branchId || "") ||
        !CUSTOMER_ID.test(customerId || "")
    ) {
        throw Error("CUSTOMER_OTP_SCOPE_INVALID");
    }

    return JSON.stringify([
        scope.ownerId.toLowerCase(),
        scope.businessId.toLowerCase(),
        scope.branchId.toLowerCase(),
        customerId
    ]);
}

function normalizeEmail(email) {
    if (typeof email !== "string") {
        throw Error("CUSTOMER_EMAIL_MISSING");
    }

    const value = email.trim();

    if (
        value.length > 254 ||
        !/^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/.test(value)
    ) {
        throw Error("CUSTOMER_EMAIL_INVALID");
    }

    return value;
}

function assertClock(now) {
    if (
        !Number.isSafeInteger(now) ||
        now < 0 ||
        now > Number.MAX_SAFE_INTEGER - RATE_WINDOW_MS
    ) {
        throw Error("CUSTOMER_OTP_CLOCK_INVALID");
    }
}

function createCustomerOtpCore({ secret } = {}) {

    if (
        !Buffer.isBuffer(secret) ||
        secret.length !== 32
    ) {
        throw Error("CUSTOMER_OTP_SECRET_REQUIRED");
    }

    const key = Buffer.from(secret);

    function digest(challenge, code) {
        return createHmac("sha256", key)
            .update(JSON.stringify([
                "PAISARULE_CUSTOMER_NOTIFICATION_CONSENT_V1",
                challenge.subject,
                challenge.email,
                challenge.challengeId,
                challenge.issuedAt,
                challenge.expiresAt,
                code
            ]))
            .digest("hex");
    }

    function matches(state, code) {
        if (
            typeof state?.digest !== "string" ||
            !/^[a-f0-9]{64}$/.test(state.digest) ||
            typeof code !== "string" ||
            !/^\d{6}$/.test(code)
        ) {
            return false;
        }

        return timingSafeEqual(
            Buffer.from(digest(state, code), "hex"),
            Buffer.from(state.digest, "hex")
        );
    }

    function assertSubject(state, expected) {
        if (!state || state.subject !== expected) {
            throw Error("CUSTOMER_OTP_SCOPE_INVALID");
        }
    }

    function issue({
        scope,
        customerId,
        email,
        previous = null,
        now,
        consentConfirmed
    }) {

        assertClock(now);

        const identity = subject(scope, customerId);
        const recipient = normalizeEmail(email);

        if (consentConfirmed !== true) {
            return { status: "CONSENT_CONFIRMATION_REQUIRED" };
        }

        if (previous) {
            assertSubject(previous, identity);

            if (
                !Number.isSafeInteger(previous.issuedAt) ||
                !Number.isSafeInteger(previous.windowStart) ||
                !Number.isSafeInteger(previous.sendCount) ||
                !Number.isSafeInteger(previous.failedAttempts) ||
                previous.sendCount < 0 ||
                previous.failedAttempts < 0 ||
                now < previous.issuedAt ||
                now < previous.windowStart
            ) {
                throw Error("CUSTOMER_OTP_STATE_INVALID");
            }

            if (
                now - previous.issuedAt <
                RESEND_COOLDOWN_MS
            ) {
                return {
                    status: "RESEND_COOLDOWN",
                    retryAfterMs:
                        RESEND_COOLDOWN_MS -
                        (now - previous.issuedAt)
                };
            }
        }

        const sameWindow = Boolean(
            previous &&
            now - previous.windowStart < RATE_WINDOW_MS
        );

        const sends = sameWindow ? previous.sendCount : 0;

        const attempts = sameWindow
            ? previous.failedAttempts
            : 0;

        if (
            sends >= MAX_SENDS ||
            attempts >= MAX_ATTEMPTS
        ) {
            return {
                status: "RATE_LIMITED",
                retryAfterMs:
                    previous.windowStart + RATE_WINDOW_MS - now
            };
        }

        let code;

        do {
            code = String(randomInt(0, 1000000))
                .padStart(6, "0");
        } while (
            previous &&
            previous.email === recipient &&
            matches(previous, code)
        );

        const state = {
            subject: identity,
            email: recipient,
            challengeId: randomBytes(16).toString("hex"),
            issuedAt: now,
            expiresAt: now + OTP_VALIDITY_MS,
            windowStart: sameWindow
                ? previous.windowStart
                : now,
            sendCount: sends + 1,
            failedAttempts: attempts,
            status: "PENDING_DELIVERY",
            consentVersion: "CUSTOMER_NOTIFICATION_CONSENT_V1"
        };

        state.digest = digest(state, code);

        // The plaintext OTP belongs only to the trusted
        // server-side mail delivery path.
        // Only state may be persisted.
        return {
            status: "ISSUED",
            state: Object.freeze(state),
            code
        };
    }

    function confirmDelivery({
        state,
        challengeId,
        accepted,
        now
    }) {

        assertClock(now);

        if (
            !state ||
            challengeId !== state.challengeId ||
            state.status !== "PENDING_DELIVERY" ||
            now < state.issuedAt
        ) {
            return { status: "STALE_CHALLENGE" };
        }

        const active =
            accepted === true &&
            now < state.expiresAt;

        return {
            status: active
                ? "DELIVERY_ACCEPTED"
                : "DELIVERY_INACTIVE",

            state: Object.freeze({
                ...state,
                status: active ? "ACTIVE" : "FAILED",
                digest: active ? state.digest : null
            })
        };
    }

    function verify({
        scope,
        customerId,
        email,
        challengeId,
        code,
        state,
        now
    }) {

        assertClock(now);

        const identity = subject(scope, customerId);

        if (!state) {
            return { status: "OTP_NOT_FOUND" };
        }

        assertSubject(state, identity);

        const recipient = normalizeEmail(email);

        if (recipient !== state.email) {
            return { status: "EMAIL_CHANGED" };
        }

        if (challengeId !== state.challengeId) {
            return { status: "STALE_CHALLENGE" };
        }

        if (now < state.issuedAt) {
            throw Error("CUSTOMER_OTP_CLOCK_INVALID");
        }

        if (state.status !== "ACTIVE") {
            return { status: "OTP_NOT_ACTIVE" };
        }

        if (now >= state.expiresAt) {
            return {
                status: "OTP_EXPIRED",
                state: Object.freeze({
                    ...state,
                    status: "EXPIRED",
                    digest: null
                })
            };
        }

        if (state.failedAttempts >= MAX_ATTEMPTS) {
            return { status: "RATE_LIMITED" };
        }

        if (!matches(state, code)) {

            const failedAttempts = state.failedAttempts + 1;

            const locked = failedAttempts >= MAX_ATTEMPTS;

            return {
                status: locked
                    ? "RATE_LIMITED"
                    : "OTP_INCORRECT",

                state: Object.freeze({
                    ...state,
                    failedAttempts,
                    status: locked ? "LOCKED" : "ACTIVE",
                    digest: locked ? null : state.digest
                })
            };
        }

        // The database integration must persist this
        // consumption and verified consent atomically.
        // It must never enable notifications automatically.

        return {
            status: "VERIFIED",
            verifiedEmail: recipient,
            verifiedAt: now,
            consentVersion: state.consentVersion,

            state: Object.freeze({
                ...state,
                status: "CONSUMED",
                digest: null,
                consumedAt: now
            })
        };
    }

    return Object.freeze({
        issue,
        confirmDelivery,
        verify
    });
}

module.exports = Object.freeze({
    createCustomerOtpCore,
    OTP_VALIDITY_MS,
    RESEND_COOLDOWN_MS,
    RATE_WINDOW_MS,
    MAX_SENDS,
    MAX_ATTEMPTS
});