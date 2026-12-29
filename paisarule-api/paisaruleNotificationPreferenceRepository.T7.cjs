"use strict";

const { createHash } = require("node:crypto");
const {
    readLatestCustomer,
    resolveRecipient
} = require("./paisaruleNotificationCustomerBinding.T7.cjs");

function eventKey(tenant, customerId) {
    return createHash("sha256")
        .update(JSON.stringify([
            ...tenant, customerId, "MEMBERSHIP_WELCOME"
        ]))
        .digest("hex");
}

// Internal server repository only.
// Caller must supply a dedicated database client and
// a freshly authenticated Owner scope.
// Never expose this function directly as an HTTP handler.

async function setPreference(client, scope, customerId, enabled) {
    if (scope?.role !== "OWNER" ||
        typeof enabled !== "boolean") {
        throw Error("NOTIFICATION_TOGGLE_NOT_AUTHORIZED");
    }

    const tenant = [
        scope.ownerId,
        scope.businessId,
        scope.branchId
    ];

    const args = [...tenant, customerId];

    let transaction = false;

    try {
        await client.query("BEGIN");
        transaction = true;

        await client.query(
            "SET LOCAL search_path = pg_catalog, public"
        );

        await client.query(
            "SET LOCAL statement_timeout = '8s'"
        );

        await client.query(
            "SET LOCAL lock_timeout = '3s'"
        );

        await client.query(`
            SELECT
                set_config('paisarule.owner_id',$1,true),
                set_config('paisarule.business_id',$2,true),
                set_config('paisarule.branch_id',$3,true)
        `, tenant);

        const result = await setPreferenceInTransaction(
            client, scope, customerId, enabled
        );

        await client.query("COMMIT");
        transaction = false;

        return result;
    } catch (error) {
        if (transaction) {
            try {
                await client.query("ROLLBACK");
            } catch {
                throw Error(
                    "NOTIFICATION_CONNECTION_DISCARD_REQUIRED"
                );
            }
        }

        throw error;
    }
}

/*
 * Internal only.
 * Requires the caller's authenticated transaction.
 * This primitive never begins or commits a transaction.
 */
async function setPreferenceInTransaction(
    client, scope, customerId, enabled
) {
    if (
        scope?.role !== "OWNER" ||
        typeof enabled !== "boolean"
    ) {
        throw Error("NOTIFICATION_TOGGLE_NOT_AUTHORIZED");
    }

    const tenant = [
        scope.ownerId,
        scope.businessId,
        scope.branchId
    ];

    const args = [...tenant, customerId];

        const customer = await readLatestCustomer(
            client, scope, customerId
        );

        await client.query(`
            INSERT INTO public.paisarule_notification_preferences (
                owner_id,business_id,branch_id,customer_id
            )
            VALUES ($1,$2,$3,$4)
            ON CONFLICT (
                owner_id,business_id,branch_id,customer_id
            ) DO NOTHING
        `, args);

        const locked = await client.query(`
            SELECT *
            FROM public.paisarule_notification_preferences
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND customer_id=$4
            FOR UPDATE
        `, args);

        if (locked.rowCount !== 1) {
            throw Error("NOTIFICATION_PREFERENCE_NOT_FOUND");
        }

        const previous = locked.rows[0];

        if (enabled) {
            const recipient = resolveRecipient(customer, {
                ...previous,
                enabled:true
            });

            if (!recipient.allowed) {
                throw Error(recipient.reason);
            }
        }

        if (previous.enabled === enabled) {

            return {
                changed:false,
                enabled,
                revision:String(previous.revision),
                lastEnabledAt:previous.last_enabled_at,
                lastDisabledAt:previous.last_disabled_at
            };
        }

        const updated = await client.query(`
            UPDATE public.paisarule_notification_preferences
            SET enabled=$5::boolean,
                first_enabled_at=CASE
                    WHEN $5 THEN
                        COALESCE(first_enabled_at,clock_timestamp())
                    ELSE first_enabled_at
                END,
                last_enabled_at=CASE
                    WHEN $5 THEN clock_timestamp()
                    ELSE last_enabled_at
                END,
                last_disabled_at=CASE
                    WHEN NOT $5 THEN clock_timestamp()
                    ELSE last_disabled_at
                END,
                revision=revision+1,
                updated_at=clock_timestamp()
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND customer_id=$4
            RETURNING *
        `, [...args, enabled]);

        if (updated.rowCount !== 1) {
            throw Error("NOTIFICATION_TOGGLE_UPDATE_FAILED");
        }

        const current = updated.rows[0];

        await client.query(`
            INSERT INTO
                public.paisarule_notification_preference_events (
                    owner_id,business_id,branch_id,customer_id,
                    actor_owner_id,action,revision
                )
            VALUES ($1,$2,$3,$4,$1,$5,$6)
        `, [
            ...args,
            enabled ? "ENABLED" : "DISABLED",
            current.revision
        ]);

        if (enabled) {
            const key = eventKey(tenant,customerId);

            await client.query(`
                INSERT INTO public.paisarule_notification_outbox (
                    owner_id,business_id,branch_id,customer_id,
                    notification_type,event_key,source_reference,
                    preference_revision,provider_idempotency_key
                )
                VALUES (
                    $1,$2,$3,$4,
                    'MEMBERSHIP_WELCOME',$5,$4,$6,$5
                )
                ON CONFLICT (
                    owner_id,business_id,branch_id,
                    notification_type,event_key
                ) DO NOTHING
            `, [...args,key,current.revision]);

            // Restore only a welcome event cancelled before
            // any provider attempt. Never resend a sent email.
            await client.query(`
                UPDATE public.paisarule_notification_outbox
                SET status='QUEUED',
                    preference_revision=$5,
                    scheduled_at=clock_timestamp(),
                    updated_at=clock_timestamp()
                WHERE owner_id=$1
                  AND business_id=$2
                  AND branch_id=$3
                  AND customer_id=$4
                  AND notification_type='MEMBERSHIP_WELCOME'
                  AND status='CANCELLED_OFF'
                  AND attempt_count=0
                  AND provider_message_id IS NULL
            `, [...args,current.revision]);
        } else {
            await client.query(`
                UPDATE public.paisarule_notification_outbox
                SET status='CANCELLED_OFF',
                    updated_at=clock_timestamp()
                WHERE owner_id=$1
                  AND business_id=$2
                  AND branch_id=$3
                  AND customer_id=$4
                  AND status IN ('QUEUED','QUOTA_PENDING')
            `, args);
        }


        return {
            changed:true,
            enabled,
            revision:String(current.revision),
            firstEnabledAt:current.first_enabled_at,
            lastEnabledAt:current.last_enabled_at,
            lastDisabledAt:current.last_disabled_at
        };

}

module.exports = Object.freeze({
    setPreference,
    setPreferenceInTransaction
});