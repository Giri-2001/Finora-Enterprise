"use strict";

// PAISARULE FAST-TRACK R9
// PostgreSQL approval confirmation persistence.
//
// Does not open connections or send emails.
// Caller supplies an authenticated, authorized DB pool.
//
// One ledger row per registration intent.
// Absence of row means NOT_SENT.
// Atomic INSERT creates SENDING only once.
// No automatic retry after any delivery attempt.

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
  return !!pool && typeof pool.query === "function";
}

function requireInputs(pool, registrationIntentId) {
  if (!validPool(pool)) {
    throw new Error("DATABASE_POOL_REQUIRED");
  }

  if (
    typeof registrationIntentId !== "string" ||
    !UUID.test(registrationIntentId)
  ) {
    throw new Error("INVALID_REGISTRATION_INTENT_ID");
  }
}

async function loadApprovedRegistration({
  pool,
  registrationIntentId
} = {}) {
  requireInputs(pool, registrationIntentId);

  const result = await pool.query(
    `SELECT
       a.registration_intent_id AS "registrationIntentId",
       a.approval_status AS "approvalStatus",
       a.owner_email AS "email",
       p.business_name AS "businessName",
       p.owner_name AS "ownerName"
     FROM public.paisarule_registration_applications a
     INNER JOIN
       public.paisarule_registration_application_profiles p
       ON p.registration_intent_id =
          a.registration_intent_id
     WHERE a.registration_intent_id = $1
       AND a.approval_status = 'APPROVED'
     LIMIT 1`,
    [registrationIntentId]
  );

  if (!result || !Array.isArray(result.rows)) {
    throw new Error("INVALID_DATABASE_RESULT");
  }

  return result.rows.length === 1
    ? Object.freeze({ ...result.rows[0] })
    : null;
}

async function claimApprovalConfirmation({
  pool,
  registrationIntentId,
  expectedStatus,
  nextStatus
} = {}) {
  requireInputs(pool, registrationIntentId);

  if (
    expectedStatus !== "NOT_SENT" ||
    nextStatus !== "SENDING"
  ) {
    return false;
  }

  const result = await pool.query(
    `INSERT INTO
       public.paisarule_approval_confirmation_deliveries
       (registration_intent_id, delivery_status)
     SELECT a.registration_intent_id, 'SENDING'
     FROM public.paisarule_registration_applications a
     INNER JOIN
       public.paisarule_registration_application_profiles p
       ON p.registration_intent_id =
          a.registration_intent_id
     WHERE a.registration_intent_id = $1
       AND a.approval_status = 'APPROVED'
     ON CONFLICT (registration_intent_id)
       DO NOTHING
     RETURNING registration_intent_id`,
    [registrationIntentId]
  );

  return result && result.rowCount === 1;
}

async function finalizeApprovalConfirmation({
  pool,
  registrationIntentId,
  expectedStatus,
  nextStatus,
  providerMessageId
} = {}) {
  requireInputs(pool, registrationIntentId);

  if (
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

  const result = await pool.query(
    `UPDATE
       public.paisarule_approval_confirmation_deliveries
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

  return result && result.rowCount === 1;
}

module.exports = Object.freeze({
  loadApprovedRegistration,
  claimApprovalConfirmation,
  finalizeApprovalConfirmation
});