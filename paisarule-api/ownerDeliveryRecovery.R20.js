"use strict";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const STALE_MINUTES = 15;

function createStaleDeliveryRecovery({
  pool,
  assertDatabaseIdentity,
  welcome,
  rejection,
  batchSize = 25
} = {}) {

  if (
    !pool ||
    typeof pool.connect !== "function" ||
    typeof assertDatabaseIdentity !== "function" ||
    !welcome ||
    typeof welcome.finalize !== "function" ||
    !rejection ||
    typeof rejection.finalize !== "function" ||
    !Number.isInteger(batchSize) ||
    batchSize < 1 ||
    batchSize > 100
  ) {
    throw Error("RECOVERY_DEPENDENCIES_INVALID");
  }

  let running = false;

  async function listStale() {

    const client = await pool.connect();

    let discard = false;

    try {

      await client.query("BEGIN READ ONLY");

      await assertDatabaseIdentity(client);

      await client.query(
        "SET LOCAL statement_timeout = '10s'"
      );

      const result = await client.query(
        `SELECT registration_intent_id,
                claim_id,
                decision
         FROM (
           SELECT registration_intent_id,
                  claim_id,
                  updated_at,
                  'APPROVED'::text AS decision
           FROM public.paisarule_owner_welcome_outbox
           WHERE delivery_status = 'SENDING'
             AND claim_id IS NOT NULL
             AND updated_at <=
                 clock_timestamp() -
                 ($1::int * interval '1 minute')

           UNION ALL

           SELECT registration_intent_id,
                  claim_id,
                  updated_at,
                  'REJECTED'::text AS decision
           FROM public.paisarule_owner_rejection_outbox
           WHERE delivery_status = 'SENDING'
             AND claim_id IS NOT NULL
             AND updated_at <=
                 clock_timestamp() -
                 ($1::int * interval '1 minute')
         ) stale_claims
         ORDER BY updated_at, registration_intent_id
         LIMIT $2`,
        [STALE_MINUTES,batchSize]
      );

      if (
        !Array.isArray(result.rows) ||
        result.rows.length > batchSize
      ) {
        throw Error("RECOVERY_SELECTION_INVALID");
      }

      await client.query("COMMIT");

      return result.rows;

    } catch {

      discard = true;

      await client.query("ROLLBACK").catch(()=>{});

      throw Error("STALE_CLAIM_SELECTION_FAILED");

    } finally {

      client.release(discard ? true : undefined);
    }
  }

  async function recover({
    authorized
  } = {}) {

    if (authorized !== true) {
      return {
        success:false,
        status:"RECOVERY_NOT_AUTHORIZED"
      };
    }

    if (running) {
      return {
        success:false,
        status:"RECOVERY_ALREADY_RUNNING"
      };
    }

    running = true;

    try {

      const rows = await listStale();

      let recovered = 0;
      let unconfirmed = 0;

      for (const row of rows) {

        if (
          !row ||
          typeof row.registration_intent_id !== "string" ||
          !UUID.test(row.registration_intent_id) ||
          typeof row.claim_id !== "string" ||
          !UUID.test(row.claim_id) ||
          !["APPROVED","REJECTED"].includes(row.decision)
        ) {

          unconfirmed++;
          continue;
        }

        const queue =
          row.decision === "APPROVED"
            ? welcome
            : rejection;

        try {

          // Existing finalization must atomically fence
          // by registration ID, claim ID and SENDING.
          // Never reset a claim to NOT_SENT.

          const result = await queue.finalize({
            authorized:true,
            registrationIntentId:
              row.registration_intent_id,
            claimId:row.claim_id,
            nextStatus:"DELIVERY_UNCERTAIN",
            providerMessageId:null
          });

          if (
            result &&
            result.success === true &&
            result.status === "DELIVERY_UNCERTAIN"
          ) {

            recovered++;

          } else {

            unconfirmed++;
          }

        } catch {

          unconfirmed++;
        }
      }

      return Object.freeze({
        success:unconfirmed === 0,
        status:unconfirmed === 0
          ? "RECOVERY_COMPLETED"
          : "RECOVERY_PARTIALLY_UNCONFIRMED",
        scanned:rows.length,
        recovered,
        unconfirmed
      });

    } finally {

      running = false;
    }
  }

  // No provider transport, retry, timer or token reissue.
  return Object.freeze({recover});
}

module.exports = Object.freeze({
  createStaleDeliveryRecovery
});