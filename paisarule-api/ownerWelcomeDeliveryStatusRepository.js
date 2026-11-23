"use strict";

// PAISARULE J5-F2-R11
//
// Internal isolated-test delivery status persistence.
// No HTTP route, email sending or automatic execution.
//
// This repository is intended to be called only from
// the trusted Welcome Email delivery orchestrator.
//
// Transitions:
// NOT_SENT -> SENDING
// SENDING -> PROVIDER_ACCEPTED
// SENDING -> DELIVERY_FAILED
// SENDING -> DELIVERY_UNCERTAIN
//
// No automatic retry or reset to NOT_SENT.
// Same-connection isolated DB identity is mandatory.

const {
  assertIsolatedRegistrationReviewClient
} = require("./registrationAdminReviewIsolationGuard");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MESSAGE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TERMINAL = new Set([
  "PROVIDER_ACCEPTED",
  "DELIVERY_FAILED",
  "DELIVERY_UNCERTAIN"
]);

function validPool(pool) {
  return pool && typeof pool.connect === "function";
}

async function runTransition(pool, sql, params) {
  const client = await pool.connect();
  let started = false;

  try {
    await client.query("BEGIN");
    started = true;

    // Must succeed on the exact connection that
    // executes the UPDATE.
    await assertIsolatedRegistrationReviewClient(client);

    const result = await client.query(sql, params);

    if (!result || result.rows.length !== 1) {
      await client.query("ROLLBACK");
      started = false;
      return false;
    }

    await client.query("COMMIT");
    started = false;

    return true;
  } catch {
    if (started) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Never expose SQL internals.
      }
    }

    throw new Error(
      "OWNER_DELIVERY_STATE_FAILED_OR_UNCONFIRMED"
    );
  } finally {
    client.release();
  }
}

async function claimOwnerWelcomeDelivery({
  pool,
  registrationIntentId,
  expectedStatus,
  nextStatus
} = {}) {
  if (!validPool(pool)) {
    throw new Error("DATABASE_POOL_REQUIRED");
  }

  if (
    typeof registrationIntentId !== "string" ||
    !UUID.test(registrationIntentId) ||
    expectedStatus !== "NOT_SENT" ||
    nextStatus !== "SENDING"
  ) {
    return false;
  }

  return runTransition(
    pool,
    `UPDATE public.paisarule_owner_setup_invitations i
     SET delivery_status = 'SENDING',
         updated_at = clock_timestamp()
     WHERE i.registration_intent_id = $1
       AND i.delivery_status = 'NOT_SENT'
       AND i.consumed_at IS NULL
       AND i.revoked_at IS NULL
       AND i.expires_at > clock_timestamp()
       AND EXISTS (
         SELECT 1
         FROM public.paisarule_registration_applications a
         WHERE a.registration_intent_id =
               i.registration_intent_id
           AND a.approval_status = 'APPROVED'
       )
     RETURNING i.registration_intent_id`,
    [registrationIntentId]
  );
}

async function finalizeOwnerWelcomeDelivery({
  pool,
  registrationIntentId,
  expectedStatus,
  nextStatus,
  providerMessageId
} = {}) {
  if (!validPool(pool)) {
    throw new Error("DATABASE_POOL_REQUIRED");
  }

  if (
    typeof registrationIntentId !== "string" ||
    !UUID.test(registrationIntentId) ||
    expectedStatus !== "SENDING" ||
    !TERMINAL.has(nextStatus)
  ) {
    return false;
  }

  if (
    nextStatus === "PROVIDER_ACCEPTED"
      ? (
          typeof providerMessageId !== "string" ||
          !MESSAGE_ID.test(providerMessageId)
        )
      : providerMessageId !== null
  ) {
    return false;
  }

  return runTransition(
    pool,
    `UPDATE public.paisarule_owner_setup_invitations
     SET delivery_status = $2,
         provider_message_id = $3,
         updated_at = clock_timestamp()
     WHERE registration_intent_id = $1
       AND delivery_status = 'SENDING'
     RETURNING registration_intent_id`,
    [
      registrationIntentId,
      nextStatus,
      providerMessageId
    ]
  );
}

module.exports = Object.freeze({
  claimOwnerWelcomeDelivery,
  finalizeOwnerWelcomeDelivery
});