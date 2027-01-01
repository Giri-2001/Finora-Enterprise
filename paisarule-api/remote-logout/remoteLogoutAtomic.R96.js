"use strict";

const {
    timingSafeEqual
} = require("node:crypto");

const {
    createRemoteLogoutOtp
} = require("../paisaruleRemoteLogoutOtp.R74.js");

const UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HEX64 = /^[a-f0-9]{64}$/;

const {
    issueReplacementSession
} = require("./remoteLogoutHandoff.R95.js");

const {
    readLoginAccess
} = require("../paisaruleSubscriberAccessRepository.T2.cjs");

function equalDigest(a,b) {

    return (
        typeof a === "string" &&
        typeof b === "string" &&
        HEX64.test(a) &&
        HEX64.test(b) &&
        timingSafeEqual(
            Buffer.from(a,"hex"),
            Buffer.from(b,"hex")
        )
    );
}

function createRemoteLogoutAtomic({

    secretHex,
    pool,
    assertDatabaseIdentity,
    resolveLockedIdentity,
    admitVerification

} = {}) {

    if (
        typeof pool?.connect !== "function" ||
        typeof assertDatabaseIdentity !== "function" ||
        typeof resolveLockedIdentity !== "function" ||
        typeof admitVerification !== "function"
    ) {
        throw Error("REMOTE_LOGOUT_DEPENDENCIES_REQUIRED");
    }

    const otp = createRemoteLogoutOtp({secretHex});

    const invalid = () => ({
        success: false,
        status: "REMOTE_LOGOUT_INVALID"
    });

    async function verifyAndLogout(input,context) {

        // Internal service only.
        // Context and identity resolver must be supplied
        // by the authenticated server gateway.

        if (
            !input ||
            typeof input.intentId !== "string" ||
            !UUID.test(input.intentId) ||
            typeof input.intentDigest !== "string" ||
            !HEX64.test(input.intentDigest) ||
            typeof input.challengeId !== "string" ||
            !UUID.test(input.challengeId) ||
            typeof input.code !== "string" ||
            !/^[0-9]{6}$/.test(input.code)
        ) {
            return invalid();
        }

        if (
            await admitVerification(input,context)
                !== true
        ) {
            return {
                success:false,
                status:"RATE_LIMITED"
            };
        }

        const client = await pool.connect();

        let begun = false;
        let discard = false;

        async function finish(result) {

            await client.query("COMMIT");

            begun = false;

            return Object.freeze(result);
        }

        try {

            await client.query("BEGIN");
            begun = true;

            await assertDatabaseIdentity(client);

            await client.query(
                "SET LOCAL search_path=pg_catalog,public"
            );

            await client.query(
                "SET LOCAL lock_timeout='5s'"
            );

            await client.query(
                "SET LOCAL statement_timeout='10s'"
            );

            // Lock owner eligibility first.
            // Resolver must authenticate the intent,
            // recheck registered Gmail and password binding.

            const identity =
                await resolveLockedIdentity(
                    client,
                    input.intentId,
                    input.intentDigest
                );

            if (
                !identity ||
                identity.verified !== true ||
                !UUID.test(identity.ownerId || "") ||
                !UUID.test(identity.businessId || "") ||
                !UUID.test(identity.branchId || "") ||
                !UUID.test(identity.sessionId || "") ||
                !HEX64.test(identity.recipientDigest || "") ||
                !HEX64.test(
                    identity.credentialBindingDigest || ""
                ) ||
                typeof identity.email !== "string" ||
                identity.email.length > 254 ||
                !/^[a-z0-9][a-z0-9._+-]*@gmail\.com$/
                    .test(identity.email)
            ) {
                return await finish(invalid());
            }

            const intents = await client.query(`

                SELECT
                    intent_id::text,
                    intent_digest,
                    owner_id::text,
                    business_id::text,
                    branch_id::text,
                    target_session_id::text,
                    recipient_digest,
                    credential_binding_digest

                FROM public.paisarule_remote_logout_intents

                WHERE intent_id=$1::uuid
                  AND consumed_at IS NULL
                  AND revoked_at IS NULL
                  AND expires_at>clock_timestamp()

                FOR UPDATE

            `,[input.intentId]);

            if (intents.rowCount !== 1) {
                return await finish(invalid());
            }

            const intent = intents.rows[0];

            if (
                intent.intent_id !== input.intentId ||
                !equalDigest(
                    intent.intent_digest,
                    input.intentDigest
                ) ||
                intent.owner_id !== identity.ownerId ||
                intent.business_id !== identity.businessId ||
                intent.branch_id !== identity.branchId ||
                intent.target_session_id !== identity.sessionId ||
                !equalDigest(
                    intent.recipient_digest,
                    identity.recipientDigest
                ) ||
                !equalDigest(
                    intent.credential_binding_digest,
                    identity.credentialBindingDigest
                )
            ) {
                return await finish(invalid());
            }

            const sessions = await client.query(`

                SELECT session_id::text

                FROM public.paisarule_owner_sessions

                WHERE session_id=$1::uuid
                  AND owner_id::text=$2
                  AND branch_id::text=$3
                  AND revoked_at IS NULL
                  AND expires_at>clock_timestamp()

                FOR UPDATE

            `,[
                identity.sessionId,
                identity.ownerId,
                identity.branchId
            ]);

            if (sessions.rowCount !== 1) {
                return await finish({
                    success:false,
                    status:"PREVIOUS_SESSION_UNAVAILABLE"
                });
            }

            const challenges = await client.query(`

                SELECT
                    challenge_id::text,
                    owner_id::text,
                    business_id::text,
                    branch_id::text,
                    target_session_id::text,
                    recipient_digest,
                    otp_digest,
                    otp_salt,
                    failed_attempts,
                    delivery_status,

                    consumed_at IS NOT NULL AS consumed,
                    revoked_at IS NOT NULL AS revoked,

                    floor(extract(epoch FROM issued_at)
                        *1000)::bigint::text AS issued_ms,

                    floor(extract(epoch FROM expires_at)
                        *1000)::bigint::text AS expires_ms,

                    floor(extract(epoch FROM resend_after)
                        *1000)::bigint::text AS resend_ms

                FROM public.paisarule_remote_logout_challenges

                WHERE challenge_id=$1::uuid
                  AND intent_id=$2::uuid
                  AND owner_id=$3::uuid
                  AND business_id=$4::uuid
                  AND branch_id=$5::uuid
                  AND target_session_id=$6::uuid

                FOR UPDATE

            `,[
                input.challengeId,
                input.intentId,
                identity.ownerId,
                identity.businessId,
                identity.branchId,
                identity.sessionId
            ]);

            if (challenges.rowCount !== 1) {
                return await finish(invalid());
            }

            const row = challenges.rows[0];

            if (
                row.delivery_status !== "SENT" ||
                !equalDigest(
                    row.recipient_digest,
                    identity.recipientDigest
                )
            ) {
                return await finish(invalid());
            }

            const clock = await client.query(`

                SELECT floor(
                    extract(epoch FROM clock_timestamp())
                    *1000
                )::bigint::text AS now_ms

            `);

            const now = Number(clock.rows[0].now_ms);

            const record = {

                challengeId:row.challenge_id,
                ownerId:row.owner_id,
                businessId:row.business_id,
                branchId:row.branch_id,
                sessionId:row.target_session_id,

                email:identity.email,
                salt:row.otp_salt,
                codeDigest:row.otp_digest,

                issuedAt:Number(row.issued_ms),
                expiresAt:Number(row.expires_ms),
                resendAfter:Number(row.resend_ms),

                attempts:row.failed_attempts,
                consumed:row.consumed,
                revoked:row.revoked
            };

            const outcome = otp.verify({
                record,
                identity,
                code:input.code,
                now
            });

            if (
                outcome.status === "OTP_INVALID" ||
                (
                    outcome.status === "OTP_LOCKED" &&
                    outcome.record.attempts >
                        record.attempts
                )
            ) {

                const counted = await client.query(`

                    UPDATE public.paisarule_remote_logout_challenges

                    SET failed_attempts=$2

                    WHERE challenge_id=$1::uuid
                      AND consumed_at IS NULL
                      AND revoked_at IS NULL

                `,[
                    input.challengeId,
                    outcome.record.attempts
                ]);

                if (counted.rowCount !== 1) {
                    throw Error("ATTEMPT_UPDATE_FAILED");
                }

                // Commit incorrect OTP attempts.
                // Never roll them back on ordinary denial.

                return await finish({
                    success:false,
                    status:outcome.status
                });
            }

            if (outcome.status !== "VERIFIED") {

                return await finish({
                    success:false,
                    status:[
                        "OTP_EXPIRED",
                        "OTP_LOCKED"
                    ].includes(outcome.status)
                        ? outcome.status
                        : "REMOTE_LOGOUT_INVALID"
                });
            }

            // TASK2: Check again after successful OTP verification.
            // Preserve the previous session if access is restricted.

            const subscriberAccess =
                await readLoginAccess(
                    client,
                    identity.ownerId
                );

            if (subscriberAccess.allowed !== true) {
                return await finish(invalid());
            }

            // Revocation, consumption and replacement share one transaction.
            // One failure rolls back everything.

            const revoked = await client.query(`

                UPDATE public.paisarule_owner_sessions

                SET revoked_at=clock_timestamp(),
                    updated_at=clock_timestamp()

                WHERE session_id=$1::uuid
                  AND owner_id::text=$2
                  AND branch_id::text=$3
                  AND revoked_at IS NULL
                  AND expires_at>clock_timestamp()

            `,[
                identity.sessionId,
                identity.ownerId,
                identity.branchId
            ]);

            if (revoked.rowCount !== 1) {
                throw Error("SESSION_REVOCATION_FAILED");
            }

            const consumed = await client.query(`

                UPDATE public.paisarule_remote_logout_challenges

                SET consumed_at=clock_timestamp()

                WHERE challenge_id=$1::uuid
                  AND intent_id=$2::uuid
                  AND consumed_at IS NULL
                  AND revoked_at IS NULL
                  AND expires_at>clock_timestamp()
                  AND delivery_status='SENT'
                  AND failed_attempts<5

            `,[
                input.challengeId,
                input.intentId
            ]);

            if (consumed.rowCount !== 1) {
                throw Error("OTP_CONSUMPTION_FAILED");
            }

            const completed = await client.query(`

                UPDATE public.paisarule_remote_logout_intents

                SET consumed_at=clock_timestamp()

                WHERE intent_id=$1::uuid
                  AND target_session_id=$2::uuid
                  AND consumed_at IS NULL
                  AND revoked_at IS NULL
                  AND expires_at>clock_timestamp()

            `,[
                input.intentId,
                identity.sessionId
            ]);

            if (completed.rowCount !== 1) {
                throw Error("INTENT_CONSUMPTION_FAILED");
            }

            // All four operations use this exact client.
            // No replacement token leaves before COMMIT.

            const replacement =
                await issueReplacementSession(
                    client,
                    identity
                );

            // PostgreSQL delivers NOTIFY only after commit.
            // Payload excludes credentials and session tokens.

            await client.query(
                "SELECT pg_notify($1,$2)",
                [
                    "paisarule_owner_session_revoked_v1",
                    JSON.stringify({
                        sessionId:identity.sessionId,
                        reason:"VERIFIED_REMOTE_LOGOUT"
                    })
                ]
            );

            return await finish({
                ...replacement,
                previousSessionRevoked:true
            });

        } catch {

            discard = true;

            if (begun) {

                try {
                    await client.query("ROLLBACK");
                } catch {}
            }

            return {
                success:false,
                status:"REMOTE_LOGOUT_UNCONFIRMED"
            };

        } finally {

            client.release(
                discard ? true : undefined
            );
        }
    }

    return Object.freeze({
        verifyAndLogout
    });
}

module.exports = Object.freeze({
    createRemoteLogoutAtomic
});