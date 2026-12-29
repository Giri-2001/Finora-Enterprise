"use strict";

const LOGIN = "paisarule_notification_scheduler_login";

const UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const ZERO_UUID = "00000000-0000-0000-0000-000000000000";

const FIELDS = Object.freeze([
    "ownerId",
    "businessId",
    "branchId"
]);

function exactScope(scope) {
    if (
        !scope ||
        typeof scope !== "object" ||
        Array.isArray(scope) ||
        Object.keys(scope).length !== FIELDS.length
    ) {
        throw Error("REMINDER_REVALIDATION_SCOPE_INVALID");
    }

    const values = [];

    for (const field of FIELDS) {
        if (
            !Object.prototype.hasOwnProperty.call(scope, field) ||
            typeof scope[field] !== "string" ||
            !UUID.test(scope[field]) ||
            scope[field] === ZERO_UUID
        ) {
            throw Error("REMINDER_REVALIDATION_SCOPE_INVALID");
        }

        values.push(scope[field]);
    }

    return values;
}

async function assertTrustedReminderScopeEligibility(client, scope) {
    if (
        !client ||
        typeof client.query !== "function"
    ) {
        throw Error("REMINDER_REVALIDATION_CLIENT_REQUIRED");
    }

    const values = exactScope(scope);

    const result = await client.query(`
        /* T7_SCOPE_ELIGIBILITY_REVALIDATION */
        SELECT
            session_user::text AS session_role,
            current_user::text AS active_role,
            EXISTS (
                SELECT 1
                FROM public.paisarule_t7_reminder_scopes()
                WHERE owner_id = $1::text
                  AND business_id = $2::text
                  AND branch_id = $3::text
            ) AS eligible
    `, values);

    if (
        !result ||
        result.rowCount !== 1 ||
        !Array.isArray(result.rows) ||
        result.rows.length !== 1
    ) {
        throw Error("REMINDER_REVALIDATION_RESULT_INVALID");
    }

    const row = result.rows[0];

    if (
        !row ||
        typeof row !== "object" ||
        Array.isArray(row) ||
        Object.keys(row).sort().join("|") !==
            "active_role|eligible|session_role"
    ) {
        throw Error("REMINDER_REVALIDATION_RESULT_INVALID");
    }

    if (
        row.session_role !== LOGIN ||
        row.active_role !== LOGIN
    ) {
        throw Error("REMINDER_REVALIDATION_LOGIN_DENIED");
    }

    if (typeof row.eligible !== "boolean") {
        throw Error("REMINDER_REVALIDATION_RESULT_INVALID");
    }

    if (row.eligible !== true) {
        throw Error("REMINDER_TENANT_NO_LONGER_ELIGIBLE");
    }

    return true;
}

module.exports = Object.freeze({
    assertTrustedReminderScopeEligibility
});