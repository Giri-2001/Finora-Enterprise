"use strict";

const {
  createAutomaticHistoryBridge
}=require("./ownerAutomaticEmailHistoryBridge.D521");

const automaticHistory=createAutomaticHistoryBridge();

const { randomUUID } = require("node:crypto");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const TERMINAL = new Set([
  "PROVIDER_ACCEPTED",
  "DELIVERY_FAILED",
  "DELIVERY_UNCERTAIN"
]);

function createRejectionOutboxRepository({
  pool,
  assertDatabaseIdentity
} = {}) {

  if (
    !pool ||
    typeof pool.connect !== "function" ||
    typeof assertDatabaseIdentity !== "function"
  ) {
    throw Error("REJECTION_REPOSITORY_DEPENDENCIES_REQUIRED");
  }

  async function transaction(operation) {

    const client = await pool.connect();

    let active = false;
    let discard = false;

    try {

      await client.query("BEGIN");
      active = true;

      await assertDatabaseIdentity(client);

      await client.query(
        "SET LOCAL lock_timeout = '5s'"
      );

      await client.query(
        "SET LOCAL statement_timeout = '10s'"
      );

      const result = await operation(client);

      await client.query("COMMIT");
      active = false;

      return result;

    } catch {

      discard = true;

      if (active) {
        try {
          await client.query("ROLLBACK");
        } catch {}
      }

      throw Error(
        "REJECTION_TRANSACTION_FAILED_OR_UNCONFIRMED"
      );

    } finally {
      client.release(discard ? true : undefined);
    }
  }

  async function claim({
    authorized,
    registrationIntentId
  } = {}) {

    if (
      authorized !== true ||
      typeof registrationIntentId !== "string" ||
      !UUID.test(registrationIntentId)
    ) {
      return {
        success: false,
        status: "INVALID_CLAIM_REQUEST"
      };
    }

    const id = registrationIntentId.toLowerCase();
    const claimId = randomUUID();

    return transaction(async client => {

      const historyApplicationLock = await client.query(
        `SELECT registration_intent_id
         FROM public.paisarule_registration_applications
         WHERE registration_intent_id=$1::uuid
           AND approval_status=$2
         FOR UPDATE`,
        [id, "REJECTED"]
      );

      if (historyApplicationLock.rowCount !== 1) {
        return {
          success:false,
          status:"OUTBOX_NOT_CLAIMABLE"
        };
      }

      const result = await client.query(
        `UPDATE public.paisarule_owner_rejection_outbox o
         SET delivery_status = 'SENDING',
             claim_id = $2::uuid,
             attempt_count = o.attempt_count + 1,
             updated_at = clock_timestamp()
         FROM public.paisarule_registration_applications a
         WHERE o.registration_intent_id = $1
           AND a.registration_intent_id =
               o.registration_intent_id
           AND a.approval_status = 'REJECTED'
           AND o.delivery_status = 'NOT_SENT'
         RETURNING o.registration_intent_id,
                   o.claim_id`,
        [id, claimId]
      );

      if (result.rowCount === 0) {
        return {
          success: false,
          status: "OUTBOX_NOT_CLAIMABLE"
        };
      }

      if (
        result.rowCount !== 1 ||
        result.rows[0].registration_intent_id !== id ||
        result.rows[0].claim_id !== claimId
      ) {
        throw Error("REJECTION_CLAIM_UNCONFIRMED");
      }

      await automaticHistory.recordClaim(client,{
        registrationIntentId:id,
        decision:"REJECTED",
        actorId:"system:email-worker",
        claimId
      });

      return {
        success: true,
        status: "CLAIMED",
        registrationIntentId: id,
        claimId
      };
    });
  }

  async function finalize({
    authorized,
    registrationIntentId,
    claimId,
    nextStatus,
    providerMessageId = null
  } = {}) {

    if (
      authorized !== true ||
      typeof registrationIntentId !== "string" ||
      !UUID.test(registrationIntentId) ||
      typeof claimId !== "string" ||
      !UUID.test(claimId) ||
      !TERMINAL.has(nextStatus) ||
      (
        nextStatus === "PROVIDER_ACCEPTED"
          ? (
              typeof providerMessageId !== "string" ||
              !UUID.test(providerMessageId)
            )
          : providerMessageId !== null
      )
    ) {
      return {
        success: false,
        status: "INVALID_FINALIZATION_REQUEST"
      };
    }

    return transaction(async client => {

      const historyApplicationLock = await client.query(
        `SELECT registration_intent_id
         FROM public.paisarule_registration_applications
         WHERE registration_intent_id=$1::uuid
           AND approval_status=$2
         FOR UPDATE`,
        [registrationIntentId, "REJECTED"]
      );

      if (historyApplicationLock.rowCount !== 1) {
        return {
          success:false,
          status:"OUTBOX_NOT_FINALIZABLE"
        };
      }

      const result = await client.query(
        `UPDATE public.paisarule_owner_rejection_outbox
         SET delivery_status = $3,
             provider_message_id = $4::uuid,
             updated_at = clock_timestamp()
         WHERE registration_intent_id = $1
           AND claim_id = $2::uuid
           AND delivery_status = 'SENDING'
         RETURNING registration_intent_id`,
        [
          registrationIntentId,
          claimId,
          nextStatus,
          providerMessageId
        ]
      );

      if (result.rowCount === 0) {
        return {
          success: false,
          status: "OUTBOX_NOT_FINALIZABLE"
        };
      }

      if (result.rowCount !== 1) {
        throw Error("REJECTION_FINALIZATION_UNCONFIRMED");
      }

      await automaticHistory.recordFinal(client,{
        registrationIntentId:registrationIntentId,
        decision:"REJECTED",
        actorId:"system:email-worker",
        claimId,
        nextStatus,
        providerMessageId,
        failureCode:
          nextStatus==="PROVIDER_ACCEPTED"
            ?null
            :nextStatus==="DELIVERY_FAILED"
              ?"LEGACY_DELIVERY_FAILED"
              :"LEGACY_OUTCOME_UNCONFIRMED"
      });

      return {
        success: true,
        status: nextStatus
      };
    });
  }

  return Object.freeze({ claim, finalize });
}

module.exports = Object.freeze({
  createRejectionOutboxRepository
});