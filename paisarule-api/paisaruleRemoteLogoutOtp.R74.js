"use strict";

const {
    randomBytes,
    randomInt,
    randomUUID,
    createHmac,
    timingSafeEqual
} = require("node:crypto");

const OTP_VALIDITY_MS = 300000;
const RESEND_COOLDOWN_MS = 60000;
const MAX_ATTEMPTS = 5;

const UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GMAIL =
    /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/;

const HEX64 = /^[a-f0-9]{64}$/;

function createRemoteLogoutOtp({
    secretHex
} = {}) {

    if (
        typeof secretHex !== "string" ||
        !/^[a-f0-9]{64}$/i.test(secretHex)
    ) {
        throw Error("REMOTE_LOGOUT_SECRET_REQUIRED");
    }

    const key = createHmac(
        "sha256",
        Buffer.from(secretHex, "hex")
    ).update(
        "PAISARULE_REMOTE_LOGOUT_KEY_V1"
    ).digest();

    function validTime(value) {

        return (
            Number.isSafeInteger(value) &&
            value >= 0 &&
            value <=
                Number.MAX_SAFE_INTEGER -
                OTP_VALIDITY_MS
        );
    }

    function validIdentity(value) {

        return Boolean(
            value &&
            UUID.test(value.ownerId || "") &&
            UUID.test(value.businessId || "") &&
            UUID.test(value.branchId || "") &&
            UUID.test(value.sessionId || "") &&
            typeof value.email === "string" &&
            value.email.length <= 254 &&
            GMAIL.test(value.email)
        );
    }

    function digest(record, code) {

        return createHmac("sha256", key)
            .update(JSON.stringify([
                "PAISARULE_REMOTE_LOGOUT_OTP_V1",
                record.challengeId,
                record.ownerId,
                record.businessId,
                record.branchId,
                record.sessionId,
                record.email,
                record.salt,
                record.issuedAt,
                record.expiresAt,
                code
            ]))
            .digest("hex");
    }

    function create({
        identity,
        now
    } = {}) {

        if (
            !validIdentity(identity) ||
            !validTime(now)
        ) {
            throw Error(
                "INVALID_REMOTE_LOGOUT_IDENTITY"
            );
        }

        const code = String(
            randomInt(0, 1000000)
        ).padStart(6, "0");

        const record = {

            challengeId: randomUUID(),

            ownerId: identity.ownerId,
            businessId: identity.businessId,
            branchId: identity.branchId,

            sessionId: identity.sessionId,

            email: identity.email,

            salt: randomBytes(32)
                .toString("hex"),

            issuedAt: now,

            expiresAt:
                now + OTP_VALIDITY_MS,

            resendAfter:
                now + RESEND_COOLDOWN_MS,

            attempts: 0,

            consumed: false,
            revoked: false
        };

        record.codeDigest =
            digest(record, code);

        // Internal result only.
        // Plaintext OTP is for mail delivery.
        // Never return this object to a renderer.

        return Object.freeze({
            code,
            record: Object.freeze(record)
        });
    }

    function validRecord(record) {

        return Boolean(
            validIdentity(record) &&
            UUID.test(record.challengeId || "") &&
            HEX64.test(record.salt || "") &&
            HEX64.test(record.codeDigest || "") &&
            validTime(record.issuedAt) &&

            record.expiresAt ===
                record.issuedAt + OTP_VALIDITY_MS &&

            record.resendAfter ===
                record.issuedAt +
                RESEND_COOLDOWN_MS &&

            Number.isInteger(record.attempts) &&
            record.attempts >= 0 &&
            record.attempts <= MAX_ATTEMPTS &&

            typeof record.consumed === "boolean" &&
            typeof record.revoked === "boolean"
        );
    }

    function sameIdentity(record, identity) {

        return (
            validIdentity(identity) &&
            record.ownerId === identity.ownerId &&
            record.businessId === identity.businessId &&
            record.branchId === identity.branchId &&
            record.sessionId === identity.sessionId &&
            record.email === identity.email
        );
    }

    function verify({
        record,
        identity,
        code,
        now
    } = {}) {

        if (
            !validRecord(record) ||
            !sameIdentity(record, identity) ||
            !validTime(now) ||
            now < record.issuedAt
        ) {
            return {
                status: "INVALID",
                record
            };
        }

        if (record.consumed || record.revoked) {
            return {
                status: "UNAVAILABLE",
                record
            };
        }

        if (now >= record.expiresAt) {
            return {
                status: "OTP_EXPIRED",
                record
            };
        }

        if (record.attempts >= MAX_ATTEMPTS) {
            return {
                status: "OTP_LOCKED",
                record
            };
        }

        const candidate =
            typeof code === "string" &&
            /^[0-9]{6}$/.test(code)
                ? code
                : "INVALID_CODE";

        const actual = Buffer.from(
            digest(record, candidate),
            "hex"
        );

        const expected = Buffer.from(
            record.codeDigest,
            "hex"
        );

        if (timingSafeEqual(actual, expected)) {

            return {
                status: "VERIFIED",

                record: Object.freeze({
                    ...record,
                    consumed: true
                })
            };
        }

        const attempts =
            record.attempts + 1;

        return {

            status: attempts >= MAX_ATTEMPTS
                ? "OTP_LOCKED"
                : "OTP_INVALID",

            record: Object.freeze({
                ...record,
                attempts
            })
        };
    }

    function canResend({
        record,
        identity,
        now
    } = {}) {

        return Boolean(
            validRecord(record) &&
            sameIdentity(record, identity) &&
            validTime(now) &&
            now >= record.resendAfter &&
            !record.consumed &&
            !record.revoked &&
            record.attempts < MAX_ATTEMPTS
        );
    }

    return Object.freeze({
        create,
        verify,
        canResend
    });
}

module.exports = Object.freeze({
    OTP_VALIDITY_MS,
    RESEND_COOLDOWN_MS,
    MAX_ATTEMPTS,
    createRemoteLogoutOtp
});