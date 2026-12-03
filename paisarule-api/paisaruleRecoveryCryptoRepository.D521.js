"use strict";

const {

    randomBytes,
    randomUUID,
    createHmac,
    timingSafeEqual

} = require("node:crypto");

const {

    createRecoveryOtpCore

} = require("./paisaruleRecoveryOtpCore.D521.js");

const UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const HEX64 = /^[a-f0-9]{64}$/;

const GMAIL =
    /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/;

function createRecoveryCryptoRepository({

    secretHex

} = {}) {

    if (

        typeof secretHex !== "string" ||

        !/^[a-f0-9]{64}$/i.test(secretHex)

    ) {

        throw Error("RECOVERY_SECRET_REQUIRED");

    }

    const rootKey = Buffer.from(secretHex, "hex");

    // Separate domain keys derived from the
    // dedicated password recovery root secret.

    function deriveKey(label) {

        return createHmac("sha256", rootKey)

            .update(
                "PAISARULE_RECOVERY_KEY_V1:" + label
            )

            .digest();

    }

    const otpKey = deriveKey("OTP");

    const recipientKey = deriveKey("RECIPIENT");

    const accountKey = deriveKey("ACCOUNT");

    const ipKey = deriveKey("IP");

    const authorizationKey =
        deriveKey("RESET_AUTHORIZATION");

    const core = createRecoveryOtpCore({

        secretHex: otpKey.toString("hex")

    });

    function digest(key, domain, values) {

        return createHmac("sha256", key)

            .update(
                JSON.stringify([domain, ...values])
            )

            .digest("hex");

    }

    function equalDigest(a, b) {

        if (

            typeof a !== "string" ||

            typeof b !== "string" ||

            !HEX64.test(a) ||

            !HEX64.test(b)

        ) {

            return false;

        }

        return timingSafeEqual(

            Buffer.from(a, "hex"),

            Buffer.from(b, "hex")

        );

    }

    function requireClient(client) {

        if (

            !client ||

            typeof client.query !== "function"

        ) {

            throw Error("TRANSACTION_CLIENT_REQUIRED");

        }

    }

    function requireIdentity(identity) {

        if (

            !identity ||

            typeof identity.ownerId !== "string" ||

            !UUID.test(identity.ownerId) ||

            typeof identity.recipientEmail !== "string" ||

            identity.recipientEmail.length > 254 ||

            !GMAIL.test(identity.recipientEmail)

        ) {

            throw Error("TRUSTED_RECOVERY_IDENTITY_REQUIRED");

        }

        return {

            ownerId: identity.ownerId.toLowerCase(),

            email: identity.recipientEmail

        };

    }

    function recipientDigest(ownerId, email) {

        return digest(

            recipientKey,

            "RECOVERY_RECIPIENT_V1",

            [ownerId, email]

        );

    }

    function accountDigest(accountScope) {

        return digest(

            accountKey,

            "RECOVERY_ACCOUNT_V1",

            [accountScope]

        );

    }

    function ipDigest(trustedIp) {

        return digest(

            ipKey,

            "RECOVERY_IP_V1",

            [trustedIp]

        );

    }

    function authorizationDigest({

        ownerId,

        challengeId,

        authorizationId,

        token

    }) {

        if (

            !UUID.test(ownerId || "") ||

            !UUID.test(challengeId || "") ||

            !UUID.test(authorizationId || "") ||

            typeof token !== "string" ||

            !HEX64.test(token)

        ) {

            throw Error("INVALID_AUTHORIZATION_BINDING");

        }

        return digest(

            authorizationKey,

            "RECOVERY_RESET_AUTH_V1",

            [
                ownerId,
                challengeId,
                authorizationId,
                token
            ]

        );

    }

    async function scalar(client, sql, params = []) {

        requireClient(client);

        const result =
            await client.query(sql, params);

        if (

            !result ||

            !Array.isArray(result.rows) ||

            result.rows.length !== 1

        ) {

            throw Error("INVALID_RECOVERY_DATABASE_RESULT");

        }

        return Object.values(result.rows[0])[0];

    }

    async function databaseNow(client) {

        const value = await scalar(client, `

            SELECT floor(

                extract(epoch FROM clock_timestamp())

                * 1000

            )::bigint::text

        `);

        const now = Number(value);

        if (

            !Number.isSafeInteger(now) ||

            now < 0

        ) {

            throw Error("INVALID_DATABASE_TIME");

        }

        return now;

    }

    // Internal operation only.
    // Caller must commit denied-request counters.
    // Account scope and IP must be server-normalized.

    async function consumeLimits(client, {

        operation,

        accountScope,

        trustedIp

    }) {

        if (

            !["REQUEST", "VERIFY", "RESET"]
                .includes(operation) ||

            typeof accountScope !== "string" ||

            accountScope.length === 0 ||

            accountScope.length > 512 ||

            typeof trustedIp !== "string" ||

            trustedIp.length === 0 ||

            trustedIp.length > 128

        ) {

            throw Error("INVALID_RECOVERY_RATE_INPUT");

        }

        const allowed = await scalar(client, `

            SELECT
                public.paisarule_recovery_consume_limits(

                    $1::text,

                    $2::text,

                    $3::text

                )

        `, [

            operation,

            accountDigest(accountScope),

            ipDigest(trustedIp)

        ]);

        return allowed === true;

    }

    // Requires an existing caller-owned transaction.
    // Identity must be resolved and revalidated by
    // the trusted service in this same transaction.
    // Never pass HTTP request identity directly.

    async function issueChallenge(client, identity) {

        requireClient(client);

        const { ownerId, email } =
            requireIdentity(identity);

        const issued = core.create({

            ownerId,

            email,

            now: await databaseNow(client)

        });

        const result = await scalar(client, `

            SELECT
                public.paisarule_recovery_issue_challenge(

                    $1::uuid,

                    $2::uuid,

                    $3::text,

                    $4::text,

                    $5::text

                )

        `, [

            ownerId,

            issued.record.challengeId,

            recipientDigest(ownerId, email),

            issued.record.codeDigest,

            issued.record.salt

        ]);

        if (result !== "ISSUED") {

            return Object.freeze({

                status: result

            });

        }

        // Internal trusted mail transport only.
        // Never return this object to an HTTP client.
        // Send email only after transaction commit.

        return Object.freeze({

            status: "ISSUED",

            ownerId,

            challengeId:
                issued.record.challengeId,

            recipientEmail: email,

            code: issued.code

        });

    }

    async function markDelivery(client, {

        ownerId,

        challengeId,

        status

    }) {

        if (

            !UUID.test(ownerId || "") ||

            !UUID.test(challengeId || "") ||

            !["SENT", "FAILED"].includes(status)

        ) {

            throw Error("INVALID_DELIVERY_INPUT");

        }

        const result = await scalar(client, `

            SELECT
                public.paisarule_recovery_mark_delivery(

                    $1::uuid,

                    $2::uuid,

                    $3::text

                )

        `, [

            ownerId,

            challengeId,

            status

        ]);

        return result === true;

    }

    function invalidVerification() {

        return Object.freeze({

            status: "INVALID",

            authorizationId: null,

            authorizationToken: null

        });

    }

    // Requires one transaction for identity recheck,
    // row locks, crypto comparison and state update.
    // Caller must commit INCORRECT and LOCKED results.

    async function verifyChallenge(client, {

        identity,

        challengeId,

        code

    }) {

        requireClient(client);

        const { ownerId, email } =
            requireIdentity(identity);

        if (

            typeof challengeId !== "string" ||

            !UUID.test(challengeId)

        ) {

            return invalidVerification();

        }

        const lockedOwner = await client.query(`

            SELECT registration_intent_id

            FROM public.paisarule_owner_credentials

            WHERE registration_intent_id=$1::uuid

            FOR UPDATE

        `, [ownerId]);

        if (lockedOwner.rowCount !== 1) {

            return invalidVerification();

        }

        const result = await client.query(`

            SELECT

                challenge_id::text,

                owner_id::text,

                otp_digest,

                otp_salt,

                recipient_digest,

                delivery_status,

                failed_attempts,

                consumed_at IS NOT NULL AS consumed,

                revoked_at IS NOT NULL AS revoked,

                verified_at IS NOT NULL AS verified,

                floor(
                    extract(epoch FROM issued_at)
                    * 1000
                )::bigint::text AS issued_ms,

                floor(
                    extract(epoch FROM expires_at)
                    * 1000
                )::bigint::text AS expires_ms,

                floor(
                    extract(epoch FROM resend_after)
                    * 1000
                )::bigint::text AS resend_ms

            FROM public.paisarule_owner_recovery_challenges

            WHERE challenge_id=$1::uuid

              AND owner_id=$2::uuid

            FOR UPDATE

        `, [

            challengeId,

            ownerId

        ]);

        if (result.rowCount !== 1) {

            return invalidVerification();

        }

        const row = result.rows[0];

        const expectedRecipient =
            recipientDigest(ownerId, email);

        if (

            !equalDigest(

                row.recipient_digest,

                expectedRecipient

            ) ||

            row.delivery_status !== "SENT" ||

            row.verified ||

            row.consumed ||

            row.revoked

        ) {

            return invalidVerification();

        }

        const record = {

            challengeId: row.challenge_id,

            ownerId: row.owner_id,

            email,

            salt: row.otp_salt,

            codeDigest: row.otp_digest,

            issuedAt: Number(row.issued_ms),

            expiresAt: Number(row.expires_ms),

            resendAfter: Number(row.resend_ms),

            attempts: Number(row.failed_attempts),

            consumed: row.consumed,

            revoked: row.revoked

        };

        const outcome = core.verify({

            record,

            code,

            now: await databaseNow(client)

        });

        if (

            !["VERIFIED", "INCORRECT", "LOCKED"]

                .includes(outcome.status)

        ) {

            return invalidVerification();

        }

        if (record.attempts >= 5) {

            return invalidVerification();

        }

        // Never accept a caller-provided match result.

        const matches =
            outcome.status === "VERIFIED";

        const authorizationId =
            matches ? randomUUID() : null;

        const token = matches

            ? randomBytes(32).toString("hex")

            : null;

        const tokenDigest = matches

            ? authorizationDigest({

                ownerId,

                challengeId: record.challengeId,

                authorizationId,

                token

            })

            : null;

        const status = await scalar(client, `

            SELECT

                public.paisarule_recovery_record_verification(

                    $1::uuid,

                    $2::uuid,

                    $3::text,

                    $4::text,

                    $5::boolean,

                    $6::uuid,

                    $7::text,

                    $8::text

                )

        `, [

            ownerId,

            record.challengeId,

            expectedRecipient,

            record.codeDigest,

            matches,

            authorizationId,

            tokenDigest,

            record.salt

        ]);

        if (status !== "VERIFIED") {

            return Object.freeze({

                status,

                authorizationId: null,

                authorizationToken: null

            });

        }

        // Release the token to the client only after
        // successful outer transaction commit.

        return Object.freeze({

            status,

            authorizationId,

            authorizationToken: token

        });

    }

    function matchesAuthorizationDigest(input, storedDigest) {

        return equalDigest(

            authorizationDigest(input),

            storedDigest

        );

    }

    return Object.freeze({

        consumeLimits,

        issueChallenge,

        markDelivery,

        verifyChallenge,

        matchesAuthorizationDigest

    });

}

module.exports = Object.freeze({

    createRecoveryCryptoRepository

});