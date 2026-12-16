"use strict";

const UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function checkOwnerOtpCooldown(
    client,
    ownerId
) {

    if (
        typeof client?.query !== "function" ||
        typeof ownerId !== "string" ||
        !UUID.test(ownerId)
    ) {
        throw Error("INVALID_COOLDOWN_SCOPE");
    }

    // Caller must hold the authoritative owner lock.
    // Check ALL recent challenges, including revoked
    // or failed ones, to prevent new-intent bypass.

    const result = await client.query(`

        SELECT

            NOT EXISTS (

                SELECT 1

                FROM public.paisarule_remote_logout_challenges

                WHERE owner_id=$1::uuid

                  AND issued_at >
                      clock_timestamp()
                      - interval '60 seconds'

            ) AS allowed

    `,[ownerId]);

    if (
        result.rowCount !== 1 ||
        typeof result.rows[0].allowed !== "boolean"
    ) {
        throw Error("COOLDOWN_RESULT_INVALID");
    }

    return result.rows[0].allowed;
}

module.exports = Object.freeze({
    checkOwnerOtpCooldown
});