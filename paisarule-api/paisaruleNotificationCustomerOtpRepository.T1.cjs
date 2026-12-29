"use strict";

const {
    createCustomerOtpCore
} = require("./paisaruleNotificationCustomerOtp.T1.cjs");

const {
    readLatestCustomer,
    resolveRecipient
} = require("./paisaruleNotificationCustomerBinding.T7.cjs");

const {
    setPreferenceInTransaction
} = require("./paisaruleNotificationPreferenceRepository.T7.cjs");

function createRepository({
    secret,
    readCustomer = readLatestCustomer,
    setPreference = setPreferenceInTransaction
} = {}) {

    const core = createCustomerOtpCore({ secret });

    function parameters(scope,customerId) {
        if (
            scope?.role !== "OWNER" ||
            typeof customerId !== "string" ||
            !/^PAISA-CUS-(?!000000$)\d{6}$/.test(customerId)
        ) {
            throw Error("CUSTOMER_OTP_SCOPE_INVALID");
        }

        return [
            scope.ownerId,
            scope.businessId,
            scope.branchId,
            customerId
        ];
    }

    async function databaseNow(client) {
        const row = await client.query(`
            SELECT floor(
                extract(epoch FROM clock_timestamp()) * 1000
            )::bigint AS now_ms
        `);

        const now = Number(row.rows[0]?.now_ms);

        if (
            row.rowCount !== 1 ||
            !Number.isSafeInteger(now) ||
            now <= 0
        ) {
            throw Error("CUSTOMER_OTP_DATABASE_CLOCK_INVALID");
        }

        return now;
    }

    async function lockState(client,args,create) {
        if (create) {
            await client.query(`
                INSERT INTO
                    public.paisarule_customer_notification_otp_t1
                    (owner_id,business_id,branch_id,customer_id)
                VALUES ($1,$2,$3,$4)
                ON CONFLICT (
                    owner_id,business_id,branch_id,customer_id
                ) DO NOTHING
            `,args);
        }

        const result = await client.query(`
            SELECT state
            FROM public.paisarule_customer_notification_otp_t1
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND customer_id=$4
            FOR UPDATE
        `,args);

        if (
            result.rowCount > 1 ||
            (create && result.rowCount !== 1)
        ) {
            throw Error("CUSTOMER_OTP_STATE_LOCK_FAILED");
        }

        return result.rows[0]?.state ?? null;
    }

    async function persistState(client,args,state) {
        const result = await client.query(`
            UPDATE public.paisarule_customer_notification_otp_t1
            SET state=$5::jsonb,
                updated_at=clock_timestamp()
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND customer_id=$4
        `,[
            ...args,
            JSON.stringify(state)
        ]);

        if (result.rowCount !== 1) {
            throw Error("CUSTOMER_OTP_STATE_WRITE_FAILED");
        }
    }

    async function currentPreference(client,args) {
        const result = await client.query(`
            SELECT enabled,verified_email,
                   consent_at,email_verified_at
            FROM public.paisarule_notification_preferences
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND customer_id=$4
        `,args);

        if (result.rowCount > 1) {
            throw Error("CUSTOMER_OTP_PREFERENCE_INVALID");
        }

        return result.rows[0] ?? null;
    }

    // These methods require an already authenticated,
    // tenant-bound transaction from the existing owner HTTP route.
    // This module never opens or commits transactions.
    //
    // issueInternal returns plaintext only to trusted mail delivery.
    // Never serialize its delivery object as an HTTP response.

    async function issueInternal(
        client,scope,customerId,consentConfirmed
    ) {
        const args = parameters(scope,customerId);

        await readCustomer(client,scope,customerId);

        const previous = await lockState(
            client,args,true
        );

        const customer = await readCustomer(
            client,scope,customerId
        );

        const pref = await currentPreference(
            client,args
        );

        if (
            resolveRecipient(customer,{
                ...pref,enabled:true
            }).allowed
        ) {
            return {status:"ALREADY_VERIFIED"};
        }

        if (!customer.email) {
            return {status:"CUSTOMER_EMAIL_MISSING"};
        }

        const result = core.issue({
            scope,
            customerId,
            email:customer.email,
            previous,
            now:await databaseNow(client),
            consentConfirmed
        });

        if (result.status !== "ISSUED") {
            return result;
        }

        await persistState(
            client,args,result.state
        );

        return {
            status:"ISSUED",

            // Internal server delivery data only.
            delivery:{
                email:result.state.email,
                challengeId:result.state.challengeId,
                expiresAt:result.state.expiresAt,
                code:result.code
            }
        };
    }

    async function confirmDeliveryInternal(
        client,scope,customerId,challengeId,accepted
    ) {
        const args = parameters(scope,customerId);

        await readCustomer(client,scope,customerId);

        const state = await lockState(
            client,args,false
        );

        if (
            !state ||
            state.challengeId !== challengeId
        ) {
            return {status:"STALE_CHALLENGE"};
        }

        const customer = await readCustomer(
            client,scope,customerId
        );

        const result = core.confirmDelivery({
            state,
            challengeId,
            accepted:
                accepted === true &&
                customer.email === state.email,
            now:await databaseNow(client)
        });

        if (result.state) {
            await persistState(
                client,args,result.state
            );
        }

        return {
            status:result.status,

            ...(result.status === "DELIVERY_ACCEPTED"
                ? {
                    challengeId:state.challengeId,
                    expiresAt:state.expiresAt
                }
                : {})
        };
    }

    async function verifyInTransaction(
        client,scope,customerId,challengeId,code
    ) {

        const args = parameters(scope,customerId);

        await readCustomer(client,scope,customerId);

        const state = await lockState(
            client,args,false
        );

        if (!state) {
            return {status:"OTP_NOT_FOUND"};
        }

        const customer = await readCustomer(
            client,scope,customerId
        );

        if (!customer.email) {
            return {status:"CUSTOMER_EMAIL_MISSING"};
        }

        const result = core.verify({
            scope,
            customerId,
            email:customer.email,
            challengeId,
            code,
            state,
            now:await databaseNow(client)
        });

        if (result.status === "EMAIL_CHANGED") {
            await persistState(client,args,{
                ...state,
                digest:null,
                status:"FAILED"
            });

            return {status:"EMAIL_CHANGED"};
        }

        if (result.state) {
            await persistState(
                client,args,result.state
            );
        }

        // Incorrect attempts and expiry persistence must commit.
        // HTTP integration must return these domain statuses,
        // not throw an error that rolls the transaction back.
        if (result.status !== "VERIFIED") {
            return {status:result.status};
        }

        // Reuse the original OFF operation:
        // existing cancellation and audit behavior is retained.
        // Verification must not trigger an enable or welcome mail.
        await setPreference(
            client,scope,customerId,false
        );

        const updated = await client.query(`
            UPDATE public.paisarule_notification_preferences
            SET verified_email=$5,
                email_verified_at=to_timestamp(
                    $6::double precision / 1000
                ),
                consent_at=to_timestamp(
                    $6::double precision / 1000
                ),
                revision=revision+1,
                updated_at=clock_timestamp()
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND customer_id=$4
              AND enabled=false
            RETURNING revision,enabled
        `,[
            ...args,
            result.verifiedEmail,
            result.verifiedAt
        ]);

        if (
            updated.rowCount !== 1 ||
            updated.rows[0]?.enabled !== false
        ) {
            throw Error("CUSTOMER_OTP_CONSENT_WRITE_FAILED");
        }

        await client.query(`
            INSERT INTO
                public.paisarule_customer_notification_consent_t1
                (
                    owner_id,business_id,branch_id,customer_id,
                    challenge_id,verified_email,consent_version,
                    verified_at,actor_owner_id
                )
            VALUES (
                $1,$2,$3,$4,$5,$6,$7,
                to_timestamp($8::double precision / 1000),
                $1
            )
        `,[
            ...args,
            challengeId,
            result.verifiedEmail,
            result.consentVersion,
            result.verifiedAt
        ]);

        return {
            status:"VERIFIED",
            customerId,
            enabled:false
        };
    }

    return Object.freeze({
        issueInternal,
        confirmDeliveryInternal,
        verifyInTransaction
    });
}

module.exports = Object.freeze({
    createRepository
});