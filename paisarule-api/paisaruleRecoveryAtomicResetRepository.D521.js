"use strict";

const {
    createHmac,
    timingSafeEqual
} = require("node:crypto");

const {
    hashOwnerPassword,
    verifyOwnerPassword
} = require("./ownerPasswordSecurity.js");

const {
    createRecoveryCryptoRepository
} = require("./paisaruleRecoveryCryptoRepository.D521.js");

const UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const HEX64 = /^[a-f0-9]{64}$/;

const GMAIL =
    /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/;

const INVALID = Object.freeze({
    status: "INVALID"
});

const INVALID_PASSWORD = Object.freeze({
    status: "INVALID_PASSWORD"
});

const PASSWORD_REUSED = Object.freeze({
    status: "PASSWORD_REUSED"
});

function validPassword(password) {

    return (

        typeof password === "string" &&

        password.length >= 12 &&

        password.length <= 128 &&

        Buffer.byteLength(
            password,
            "utf8"
        ) <= 256 &&

        !/[\u0000-\u001f\u007f]/.test(
            password
        )

    );

}

function createRecoveryAtomicResetRepository({

    secretHex

} = {}) {

    if (

        typeof secretHex !== "string" ||

        !/^[a-fA-F0-9]{64}$/.test(secretHex)

    ) {

        throw Error(
            "RECOVERY_SECRET_REQUIRED"
        );

    }

    // Reuse the existing authorization
    // authentication implementation.

    const cryptoRepository =
        createRecoveryCryptoRepository({
            secretHex
        });

    // Use the same recipient binding contract
    // as the existing Crypto Repository.

    const recipientKey = createHmac(

        "sha256",

        Buffer.from(secretHex,"hex")

    )

    .update(
        "PAISARULE_RECOVERY_KEY_V1:RECIPIENT"
    )

    .digest();

    function matchesRecipient(
        ownerId,
        email,
        storedDigest
    ) {

        if (

            typeof storedDigest !== "string" ||

            !HEX64.test(storedDigest)

        ) {

            return false;

        }

        const calculated = createHmac(

            "sha256",

            recipientKey

        )

        .update(
            JSON.stringify([

                "RECOVERY_RECIPIENT_V1",

                ownerId,

                email

            ])
        )

        .digest();

        return timingSafeEqual(

            calculated,

            Buffer.from(storedDigest,"hex")

        );

    }

    // INTERNAL ONLY.
    //
    // Must be invoked inside one transaction
    // after lookupLocked() has validated
    // the Owner identity using the same client.
    //
    // Do not accept identity from HTTP JSON.
    // Do not call this with a pool directly.
    //
    // Caller must commit only after success.
    // Any thrown exception must cause rollback.

    async function resetPassword(client,input) {

        if (

            !client ||

            typeof client.query !== "function"

        ) {

            throw Error(
                "TRANSACTION_CLIENT_REQUIRED"
            );

        }

        const identity = input?.identity;

        if (

            !identity ||

            typeof identity.ownerId !== "string" ||

            !UUID.test(identity.ownerId) ||

            typeof identity.recipientEmail
                !== "string" ||

            identity.recipientEmail.length > 254 ||

            !GMAIL.test(identity.recipientEmail)

        ) {

            return INVALID;

        }

        const ownerId =
            identity.ownerId.toLowerCase();

        const email =
            identity.recipientEmail;

        const challengeId =
            input.challengeId;

        const authorizationId =
            input.authorizationId;

        const authorizationToken =
            input.authorizationToken;

        if (

            typeof challengeId !== "string" ||

            !UUID.test(challengeId) ||

            typeof authorizationId !== "string" ||

            !UUID.test(authorizationId) ||

            typeof authorizationToken !== "string" ||

            !HEX64.test(authorizationToken)

        ) {

            return INVALID;

        }

        const challenge =
            challengeId.toLowerCase();

        const authorization =
            authorizationId.toLowerCase();

        const newPassword =
            input.newPassword;

        if (

            !validPassword(newPassword) ||

            newPassword !== input.confirmPassword

        ) {

            return INVALID_PASSWORD;

        }

        // Lock authoritative credentials first.
        // The identity service must already
        // hold the remaining eligibility locks.

        const credentials = await client.query(`

            SELECT

                password_hash,

                credential_version::text

            FROM public.paisarule_owner_credentials

            WHERE registration_intent_id=$1::uuid

              AND activated_at <= clock_timestamp()

            FOR UPDATE

        `,[ownerId]);

        if (

            credentials.rowCount !== 1 ||

            credentials.rows.length !== 1

        ) {

            return INVALID;

        }

        const current = credentials.rows[0];

        if (

            typeof current.password_hash !== "string" ||

            typeof current.credential_version
                !== "string" ||

            !UUID.test(current.credential_version)

        ) {

            throw Error(
                "CREDENTIAL_STATE_INVALID"
            );

        }

        // Lock and validate the verified OTP
        // challenge before locking its reset grant.

        const challenges = await client.query(`

            SELECT

                recipient_digest,

                credential_version::text

            FROM public.paisarule_owner_recovery_challenges

            WHERE challenge_id=$1::uuid

              AND owner_id=$2::uuid

              AND credential_version=$3::uuid

              AND delivery_status='SENT'

              AND verified_at IS NOT NULL

              AND consumed_at=verified_at

              AND revoked_at IS NULL

            FOR UPDATE

        `,[

            challenge,

            ownerId,

            current.credential_version

        ]);

        if (

            challenges.rowCount !== 1 ||

            challenges.rows.length !== 1

        ) {

            return INVALID;

        }

        if (

            !matchesRecipient(

                ownerId,

                email,

                challenges.rows[0].recipient_digest

            )

        ) {

            return INVALID;

        }

        // The grant has its own expiry.
        // It must not be extended by OTP timing
        // or by a client-provided timestamp.

        const grants = await client.query(`

            SELECT

                authorization_digest,

                credential_version::text

            FROM public.paisarule_owner_reset_authorizations

            WHERE authorization_id=$1::uuid

              AND challenge_id=$2::uuid

              AND owner_id=$3::uuid

              AND credential_version=$4::uuid

              AND consumed_at IS NULL

              AND revoked_at IS NULL

              AND issued_at <= clock_timestamp()

              AND expires_at > clock_timestamp()

            FOR UPDATE

        `,[

            authorization,

            challenge,

            ownerId,

            current.credential_version

        ]);

        if (

            grants.rowCount !== 1 ||

            grants.rows.length !== 1

        ) {

            return INVALID;

        }

        const grant = grants.rows[0];

        if (

            !cryptoRepository.matchesAuthorizationDigest(

                {

                    ownerId,

                    challengeId: challenge,

                    authorizationId: authorization,

                    token: authorizationToken

                },

                grant.authorization_digest

            )

        ) {

            return INVALID;

        }

        // An authenticated recovery request
        // may not reuse the current password.

        if (

            await verifyOwnerPassword(

                newPassword,

                current.password_hash

            )

        ) {

            return PASSWORD_REUSED;

        }

        // Existing scrypt v1 format.
        // Never send the plaintext password
        // to PostgreSQL.

        const newHash =
            await hashOwnerPassword(newPassword);

        // Recheck grant expiry after hashing.
        // Consume before password replacement.
        // Credential rotation will revoke other
        // unused recovery authorizations.

        const consumed = await client.query(`

            WITH t AS MATERIALIZED (

                SELECT clock_timestamp() AS ts

            )

            UPDATE public.paisarule_owner_reset_authorizations a

            SET

                consumed_at=t.ts,

                updated_at=GREATEST(
                    t.ts,a.updated_at
                )

            FROM t

            WHERE a.authorization_id=$1::uuid

              AND a.challenge_id=$2::uuid

              AND a.owner_id=$3::uuid

              AND a.credential_version=$4::uuid

              AND a.consumed_at IS NULL

              AND a.revoked_at IS NULL

              AND a.issued_at <= t.ts

              AND a.expires_at > t.ts

            RETURNING a.authorization_id

        `,[

            authorization,

            challenge,

            ownerId,

            current.credential_version

        ]);

        if (consumed.rowCount !== 1) {

            return INVALID;

        }

        // From this point any unexpected result
        // must throw so the entire transaction
        // rolls back, including grant consumption.

        const replaced = await client.query(`

            UPDATE public.paisarule_owner_credentials

            SET

                password_hash=$2,

                updated_at=GREATEST(
                    clock_timestamp(),
                    updated_at
                )

            WHERE registration_intent_id=$1::uuid

              AND credential_version=$3::uuid

            RETURNING credential_version::text

        `,[

            ownerId,

            newHash,

            current.credential_version

        ]);

        if (

            replaced.rowCount !== 1 ||

            replaced.rows.length !== 1 ||

            !UUID.test(
                replaced.rows[0].credential_version || ""
            ) ||

            replaced.rows[0].credential_version ===
                current.credential_version

        ) {

            throw Error(
                "ATOMIC_CREDENTIAL_REPLACEMENT_FAILED"
            );

        }

        // Revoke only this Owner's sessions.
        // No branch-wide or global session revocation.

        const revoked = await client.query(`

            WITH t AS MATERIALIZED (

                SELECT clock_timestamp() AS ts

            )

            UPDATE public.paisarule_owner_sessions s

            SET

                revoked_at=GREATEST(
                    t.ts,s.created_at
                ),

                updated_at=GREATEST(
                    t.ts,s.created_at,s.updated_at
                )

            FROM t

            WHERE s.owner_id=$1

              AND s.revoked_at IS NULL

            RETURNING s.session_id

        `,[ownerId]);

        if (

            !Number.isInteger(revoked.rowCount) ||

            revoked.rowCount < 0

        ) {

            throw Error(
                "ATOMIC_SESSION_REVOCATION_FAILED"
            );

        }

        // Trusted internal result only.
        // Release success after outer COMMIT.
        // Never create a new login session here.
        // Notification belongs outside the transaction.

        return Object.freeze({

            status: "RESET",

            ownerId,

            recipientEmail: email,

            revokedSessions: revoked.rowCount

        });

    }

    return Object.freeze({

        resetPassword

    });

}

module.exports = Object.freeze({

    createRecoveryAtomicResetRepository

});