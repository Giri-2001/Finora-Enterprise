"use strict";

const {
  createAutomaticHistoryBridge
}=require("./ownerAutomaticEmailHistoryBridge.D521");

const automaticHistory=createAutomaticHistoryBridge();

const { randomUUID } = require("node:crypto");

/*
 * PAISARULE D512
 *
 * Atomic Welcome Outbox Claim / Finalize.
 *
 * SOURCE ONLY.
 * No scheduler or production wiring.
 * No automatic retry of SENDING or uncertain mail.
 *
 * Requires D511 proposed table migration.
 * Uses the existing isolated database identity guard.
 *
 * The encrypted payload must only be decrypted by a
 * trusted internal delivery worker, never an API caller.
 */

const {
  assertIsolatedRegistrationReviewClient
} = require("./registrationAdminReviewIsolationGuard");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MESSAGE_ID =
  /^[A-Za-z0-9_-]{1,128}$/;

const TERMINAL = new Set([
  "PROVIDER_ACCEPTED",
  "DELIVERY_FAILED",
  "DELIVERY_UNCERTAIN"
]);

function failed(status) {
  return Object.freeze({
    success: false,
    status
  });
}

function validateDependencies(pool, isolationGuard) {
  if (
    !pool ||
    typeof pool.connect !== "function" ||
    typeof isolationGuard !== "function"
  ) {
    throw new Error("OUTBOX_DEPENDENCIES_INVALID");
  }
}

async function inIsolatedTransaction(
  pool,
  isolationGuard,
  operation
) {
  const client = await pool.connect();
  let transactionStarted = false;
  let discard = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    await isolationGuard(client);
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '10s'");
    await client.query("SET LOCAL search_path = pg_catalog, public");

    const result = await operation(client);

    await client.query("COMMIT");
    transactionStarted = false;

    return result;
  } catch {
    discard = true;
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // A failed rollback must never imply success.
      }
    }

    throw new Error(
      "OUTBOX_TRANSACTION_FAILED_OR_UNCONFIRMED"
    );
  } finally {
    client.release(discard ? true : undefined);
  }
}

/*
 * Claim exactly one NOT_SENT outbox entry.
 *
 * A successful claim moves it permanently to SENDING
 * until a trusted finalization/reconciliation occurs.
 *
 * No lease timeout automatically requeues a message:
 * the provider may already have accepted it.
 */

async function claimOwnerWelcomeOutbox({
  pool,
  authorized,
  registrationIntentId,
  isolationGuard = assertIsolatedRegistrationReviewClient
} = {}) {
  if (authorized !== true) {
    return failed("UNAUTHORIZED");
  }

  if (
    typeof registrationIntentId !== "string" ||
    !UUID.test(registrationIntentId)
  ) {
    return failed("INVALID_REGISTRATION_ID");
  }

  validateDependencies(pool, isolationGuard);

  const claimId = randomUUID();

  return inIsolatedTransaction(
    pool,
    isolationGuard,
    async client => {
      const historyApplicationLock = await client.query(
        `SELECT registration_intent_id
         FROM public.paisarule_registration_applications
         WHERE registration_intent_id=$1::uuid
           AND approval_status=$2
         FOR UPDATE`,
        [registrationIntentId, "APPROVED"]
      );

      if (historyApplicationLock.rowCount !== 1) {
        return {
          success:false,
          status:"OUTBOX_NOT_CLAIMABLE"
        };
      }

      const claimed = await client.query(
        `UPDATE public.paisarule_owner_welcome_outbox o
         SET delivery_status = 'SENDING',
             claim_id = $2::uuid,
             attempt_count = o.attempt_count + 1,
             updated_at = clock_timestamp()
         FROM public.paisarule_owner_setup_invitations i,
              public.paisarule_registration_applications a
         WHERE o.registration_intent_id = $1
           AND o.delivery_status = 'NOT_SENT'
           AND o.registration_intent_id =
               i.registration_intent_id
           AND o.registration_intent_id =
               a.registration_intent_id
           AND i.delivery_status = 'NOT_SENT'
           AND i.consumed_at IS NULL
           AND i.revoked_at IS NULL
           AND i.expires_at > clock_timestamp()
           AND a.approval_status = 'APPROVED'
           AND NOT EXISTS (
             SELECT 1
             FROM public.paisarule_owner_credentials c
             WHERE c.registration_intent_id = $1
           )
         RETURNING
           o.registration_intent_id,
           o.encrypted_payload,
           o.claim_id`,
        [registrationIntentId, claimId]
      );

      if (
        !claimed ||
        !Array.isArray(claimed.rows) ||
        claimed.rows.length !== 1
      ) {
        return failed("OUTBOX_NOT_CLAIMABLE");
      }

      const envelope = claimed.rows[0].encrypted_payload;

      if (claimed.rows[0].claim_id !== claimId) {
        throw new Error("CLAIM_OWNERSHIP_UNCONFIRMED");
      }

      if (
        !envelope ||
        typeof envelope !== "object" ||
        envelope.version !== 1
      ) {
        // Throw so the UPDATE also rolls back.
        throw new Error("ENVELOPE_INVALID");
      }

      await automaticHistory.recordClaim(client,{
        registrationIntentId:registrationIntentId,
        decision:"APPROVED",
        actorId:"system:email-worker",
        claimId
      });

      return Object.freeze({
        success: true,
        status: "CLAIMED",
        registrationIntentId,
        claimId,
        encryptedPayload: envelope
      });
    }
  );
}

/*
 * Finalize a confirmed worker-owned SENDING record.
 *
 * The caller must own the claim. This version has no
 * claim token / fencing ID, so it must not be wired
 * to parallel production delivery workers yet.
 */

async function finalizeOwnerWelcomeOutbox({
  pool,
  authorized,
  registrationIntentId,
  nextStatus,
  providerMessageId = null,
  claimId,
  isolationGuard = assertIsolatedRegistrationReviewClient
} = {}) {
  if (authorized !== true) {
    return failed("UNAUTHORIZED");
  }

  if (
    typeof registrationIntentId !== "string" ||
    !UUID.test(registrationIntentId) ||
    !TERMINAL.has(nextStatus)
  ) {
    return failed("INVALID_FINALIZATION_REQUEST");
  }

  if (
    nextStatus === "PROVIDER_ACCEPTED"
      ? (
          typeof providerMessageId !== "string" ||
          !MESSAGE_ID.test(providerMessageId)
        )
      : providerMessageId !== null
  ) {
    return failed("INVALID_PROVIDER_RECEIPT");
  }

  // A finalizer must present the exact committed claim ID.
  if (typeof claimId !== "string" || !UUID.test(claimId)) {
    return failed("INVALID_CLAIM_ID");
  }

  validateDependencies(pool, isolationGuard);

  return inIsolatedTransaction(
    pool,
    isolationGuard,
    async client => {
      /*
       * Update both states in a single transaction.
       * The first update is the compare-and-swap guard.
       */
      const historyApplicationLock = await client.query(
        `SELECT registration_intent_id
         FROM public.paisarule_registration_applications
         WHERE registration_intent_id=$1::uuid
           AND approval_status=$2
         FOR UPDATE`,
        [registrationIntentId, "APPROVED"]
      );

      if (historyApplicationLock.rowCount !== 1) {
        return {
          success:false,
          status:"OUTBOX_NOT_FINALIZABLE"
        };
      }

      const outbox = await client.query(
        `UPDATE public.paisarule_owner_welcome_outbox
         SET delivery_status = $2,
             provider_message_id = $3,
             updated_at = clock_timestamp()
         WHERE registration_intent_id = $1
           AND delivery_status = 'SENDING'
           AND claim_id = $4::uuid
         RETURNING registration_intent_id`,
        [
          registrationIntentId,
          nextStatus,
          providerMessageId,
          claimId
        ]
      );

      if (
        !outbox ||
        !Array.isArray(outbox.rows) ||
        outbox.rows.length !== 1
      ) {
        return failed("OUTBOX_NOT_FINALIZABLE");
      }

      const invitation = await client.query(
        `UPDATE public.paisarule_owner_setup_invitations
         SET delivery_status = $2,
             provider_message_id = $3,
             updated_at = clock_timestamp()
         WHERE registration_intent_id = $1
           AND delivery_status = 'NOT_SENT'
         RETURNING registration_intent_id`,
        [
          registrationIntentId,
          nextStatus,
          providerMessageId
        ]
      );

      if (
        !invitation ||
        !Array.isArray(invitation.rows) ||
        invitation.rows.length !== 1
      ) {
        // Roll back BOTH updates.
        throw new Error("INVITATION_STATE_CONFLICT");
      }

      await automaticHistory.recordFinal(client,{
        registrationIntentId:registrationIntentId,
        decision:"APPROVED",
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

      return Object.freeze({
        success: true,
        status: nextStatus,
        registrationIntentId
      });
    }
  );
}

module.exports = Object.freeze({
  claimOwnerWelcomeOutbox,
  finalizeOwnerWelcomeOutbox
});