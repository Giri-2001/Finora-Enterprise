"use strict";

const {
    createHmac
} = require("node:crypto");

const {
    isIP
} = require("node:net");

const UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const HEX64 = /^[a-f0-9]{64}$/;

const POLICIES = Object.freeze({

    INTENT: Object.freeze({
        owner: 5,
        ip: 20,
        seconds: 900
    }),

    SEND: Object.freeze({
        owner: 3,
        ip: 15,
        seconds: 900
    }),

    VERIFY: Object.freeze({
        owner: 15,
        ip: 60,
        seconds: 900
    })
});

function createRemoteLogoutPersistence({

    secretHex

}={}) {

    if (
        typeof secretHex !== "string" ||
        !/^[a-f0-9]{64}$/i.test(secretHex)
    ) {
        throw Error("REMOTE_LOGOUT_SECRET_REQUIRED");
    }

    const key=Buffer.from(secretHex,"hex");

    function scopeDigest(type,value) {

        return createHmac("sha256",key)
            .update(JSON.stringify([
                "PAISARULE_REMOTE_LOGOUT_RATE_V1",
                type,
                value
            ]))
            .digest("hex");
    }

    function requireClient(client) {

        if (
            !client ||
            typeof client.query !== "function"
        ) {
            throw Error("TRANSACTION_CLIENT_REQUIRED");
        }
    }

    async function consumeLimits(client,{

        operation,

        ownerId,

        trustedIp

    }={}) {

        requireClient(client);

        if (
            !Object.hasOwn(POLICIES,operation) ||
            typeof ownerId !== "string" ||
            !UUID.test(ownerId) ||
            typeof trustedIp !== "string" ||
            !isIP(trustedIp)
        ) {
            throw Error("INVALID_RATE_LIMIT_SCOPE");
        }

        const policy=POLICIES[operation];

        const scopes=[

            {
                type:"IP",
                value:trustedIp,
                limit:policy.ip
            },

            {
                type:"OWNER",
                value:ownerId,
                limit:policy.owner
            }
        ];

        let allowed=true;

        // Always acquire rate rows in the same order.
        // Caller must commit denied-request counters.

        for(const scope of scopes) {

            const result=await client.query(`

                INSERT INTO
                public.paisarule_remote_logout_rate_limits
                (
                    operation,
                    scope_type,
                    scope_digest,
                    window_started_at,
                    request_count
                )

                VALUES (
                    $1,$2,$3,
                    clock_timestamp(),
                    1
                )

                ON CONFLICT (
                    operation,
                    scope_type,
                    scope_digest
                )

                DO UPDATE SET

                    request_count=CASE

                        WHEN
                        paisarule_remote_logout_rate_limits
                            .window_started_at
                        <= clock_timestamp()
                           - ($4::int * interval '1 second')

                        THEN 1

                        ELSE LEAST(
                            paisarule_remote_logout_rate_limits
                                .request_count,
                            $5::int
                        ) + CASE

                            WHEN
                            paisarule_remote_logout_rate_limits
                                .request_count >= $5::int

                            THEN 0
                            ELSE 1

                        END

                    END,

                    window_started_at=CASE

                        WHEN
                        paisarule_remote_logout_rate_limits
                            .window_started_at
                        <= clock_timestamp()
                           - ($4::int * interval '1 second')

                        THEN clock_timestamp()

                        ELSE
                        paisarule_remote_logout_rate_limits
                            .window_started_at

                    END

                RETURNING request_count

            `,[

                operation,

                scope.type,

                scopeDigest(
                    scope.type,
                    scope.value
                ),

                policy.seconds,

                scope.limit+1
            ]);

            if (
                result.rowCount!==1 ||
                !Number.isInteger(
                    result.rows[0].request_count
                ) ||
                result.rows[0].request_count<1
            ) {
                throw Error("RATE_LIMIT_RESULT_INVALID");
            }

            if (
                result.rows[0].request_count>
                    scope.limit
            ) {
                allowed=false;
            }
        }

        return allowed;
    }

    function validateRecord(record) {

        if (!record) {
            return false;
        }

        for(const field of [

            "intentId",
            "ownerId",
            "businessId",
            "branchId",
            "targetSessionId"

        ]) {

            if (
                typeof record[field]!=="string" ||
                !UUID.test(record[field])
            ) {
                return false;
            }
        }

        for(const field of [

            "intentDigest",
            "recipientDigest",
            "credentialBindingDigest"

        ]) {

            if (
                typeof record[field]!=="string" ||
                !HEX64.test(record[field])
            ) {
                return false;
            }
        }

        return (

            Number.isSafeInteger(record.createdAt) &&

            record.createdAt>0 &&

            Number.isSafeInteger(record.expiresAt) &&

            record.expiresAt===
                record.createdAt+600000
        );
    }

    async function persistIntent(
        client,
        record
    ) {

        requireClient(client);

        // Internal transaction-only operation.
        // Caller must hold the authenticated owner lock,
        // recheck current password and admit rate limits.
        // Never accept a client-created record.

        if (!validateRecord(record)) {
            throw Error("INVALID_RECOVERY_INTENT");
        }

        const session=await client.query(`

            SELECT session_id::text

            FROM public.paisarule_owner_sessions

            WHERE session_id=$1::uuid

              AND owner_id::text=$2

              AND branch_id::text=$3

              AND revoked_at IS NULL

              AND expires_at>clock_timestamp()

            FOR UPDATE

        `,[

            record.targetSessionId,

            record.ownerId,

            record.branchId
        ]);

        if (
            session.rowCount!==1 ||
            session.rows[0].session_id!==
                record.targetSessionId
        ) {
            return Object.freeze({
                status:"PREVIOUS_SESSION_UNAVAILABLE"
            });
        }

        // Supersede pending recovery requests only.
        // Never revoke the active owner session here.

        await client.query(`

            UPDATE
            public.paisarule_remote_logout_challenges

            SET revoked_at=clock_timestamp()

            WHERE owner_id=$1::uuid

              AND consumed_at IS NULL

              AND revoked_at IS NULL

        `,[record.ownerId]);

        await client.query(`

            UPDATE
            public.paisarule_remote_logout_intents

            SET revoked_at=clock_timestamp()

            WHERE owner_id=$1::uuid

              AND consumed_at IS NULL

              AND revoked_at IS NULL

        `,[record.ownerId]);

        const result=await client.query(`

            INSERT INTO
            public.paisarule_remote_logout_intents
            (

                intent_id,

                intent_digest,

                owner_id,

                business_id,

                branch_id,

                target_session_id,

                recipient_digest,

                credential_binding_digest,

                created_at,

                expires_at
            )

            SELECT

                $1::uuid,

                $2,

                $3::uuid,

                $4::uuid,

                $5::uuid,

                $6::uuid,

                $7,

                $8,

                $9::timestamptz,

                $10::timestamptz

            WHERE $9::timestamptz
                    <= clock_timestamp()

              AND $10::timestamptz
                    > clock_timestamp()

            RETURNING intent_id::text

        `,[

            record.intentId,

            record.intentDigest,

            record.ownerId,

            record.businessId,

            record.branchId,

            record.targetSessionId,

            record.recipientDigest,

            record.credentialBindingDigest,

            new Date(record.createdAt),

            new Date(record.expiresAt)
        ]);

        if (
            result.rowCount!==1 ||
            result.rows[0].intent_id!==
                record.intentId
        ) {
            // Caller must roll back the entire transaction.
            throw Error("RECOVERY_INTENT_INSERT_FAILED");
        }

        return Object.freeze({

            status:"RECOVERY_INTENT_CREATED",

            intentId:record.intentId
        });
    }

    return Object.freeze({

        consumeLimits,

        persistIntent
    });
}

module.exports=Object.freeze({

    createRemoteLogoutPersistence,

    POLICIES
});