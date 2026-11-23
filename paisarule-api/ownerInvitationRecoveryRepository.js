"use strict";

/*
 * PAISARULE D508
 *
 * Explicit, trusted invitation recovery transaction.
 *
 * NOT a public endpoint.
 * NOT an automatic retry.
 * NOT connected to production.
 *
 * Expected token hash is an internal compare-and-swap
 * value from a trusted, separately authorized review.
 *
 * It must never be exposed in an owner-facing API.
 */

const {
  assertIsolatedRegistrationReviewClient
} = require("./registrationAdminReviewIsolationGuard");

const {
  createOwnerSetupToken,
  buildOwnerSetupUrl
} = require("./registrationOwnerSetupToken");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const HASH = /^[0-9a-f]{64}$/;

async function recoverApprovedOwnerInvitation({
  pool,
  authorized,
  operatorConfirmed,
  registrationIntentId,
  expectedTokenHash,
  isolationGuard = assertIsolatedRegistrationReviewClient
} = {}) {
  if (
    authorized !== true ||
    operatorConfirmed !== true
  ) {
    return Object.freeze({
      success: false,
      status: "RECOVERY_NOT_AUTHORIZED"
    });
  }

  if (
    typeof registrationIntentId !== "string" ||
    !UUID.test(registrationIntentId) ||
    typeof expectedTokenHash !== "string" ||
    !HASH.test(expectedTokenHash)
  ) {
    return Object.freeze({
      success: false,
      status: "INVALID_RECOVERY_REQUEST"
    });
  }

  if (
    !pool ||
    typeof pool.connect !== "function" ||
    typeof isolationGuard !== "function"
  ) {
    throw new Error("TRUSTED_RECOVERY_DEPENDENCIES_REQUIRED");
  }

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    // Required before accessing protected registration rows.
    await isolationGuard(client);

    // Lock both the invitation and its registration.
    // No other recovery can rotate this invitation
    // concurrently while the transaction is active.
    const selected = await client.query(
      `SELECT
         i.registration_intent_id,
         i.token_hash,
         i.delivery_status,
         i.consumed_at,
         i.revoked_at,
         a.approval_status
       FROM public.paisarule_owner_setup_invitations i
       JOIN public.paisarule_registration_applications a
         ON a.registration_intent_id =
            i.registration_intent_id
       WHERE i.registration_intent_id = $1
       FOR UPDATE OF i, a`,
      [registrationIntentId]
    );

    if (
      !selected ||
      !Array.isArray(selected.rows) ||
      selected.rows.length !== 1
    ) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return Object.freeze({
        success: false,
        status: "INVITATION_NOT_FOUND"
      });
    }

    const row = selected.rows[0];

    if (
      row.approval_status !== "APPROVED" ||
      row.consumed_at !== null ||
      row.revoked_at !== null
    ) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return Object.freeze({
        success: false,
        status: "INVITATION_NOT_ELIGIBLE"
      });
    }

    // Fail closed on in-flight or ambiguous emails.
    // Provider reconciliation must happen first.
    if (
      row.delivery_status !== "NOT_SENT" &&
      row.delivery_status !== "DELIVERY_FAILED"
    ) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return Object.freeze({
        success: false,
        status: "DELIVERY_RECONCILIATION_REQUIRED"
      });
    }

    // Compare-and-swap: an older recovery request
    // must never replace a newly issued invitation.
    if (row.token_hash !== expectedTokenHash) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return Object.freeze({
        success: false,
        status: "INVITATION_CHANGED"
      });
    }

    /*
     * PAISARULE D514
     *
     * A durable encrypted outbox may already contain
     * the original setup URL.
     *
     * Never rotate its invitation independently:
     * doing so would invalidate the outbox URL.
     *
     * The future atomic recovery path must update
     * invitation + encrypted outbox together.
     *
     * Missing outbox table or query failure throws,
     * causing transaction rollback (fail closed).
     */
    const existingOutbox = await client.query(
      `SELECT registration_intent_id
       FROM public.paisarule_owner_welcome_outbox
       WHERE registration_intent_id = $1
       FOR UPDATE`,
      [registrationIntentId]
    );

    if (
      !existingOutbox ||
      !Array.isArray(existingOutbox.rows)
    ) {
      throw new Error("OUTBOX_STATE_UNCONFIRMED");
    }

    if (existingOutbox.rows.length !== 0) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return Object.freeze({
        success: false,
        status: "ATOMIC_OUTBOX_RECOVERY_REQUIRED"
      });
    }

    const existingOwner = await client.query(
      `SELECT 1
       FROM public.paisarule_owner_credentials
       WHERE registration_intent_id = $1
       LIMIT 1`,
      [registrationIntentId]
    );

    if (
      !existingOwner ||
      !Array.isArray(existingOwner.rows)
    ) {
      throw new Error("OWNER_STATUS_UNCONFIRMED");
    }

    if (existingOwner.rows.length > 0) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return Object.freeze({
        success: false,
        status: "OWNER_ALREADY_ACTIVATED"
      });
    }

    const generated = createOwnerSetupToken();

    if (
      !generated ||
      typeof generated.token !== "string" ||
      typeof generated.tokenHash !== "string" ||
      !HASH.test(generated.tokenHash)
    ) {
      throw new Error("TOKEN_GENERATION_UNCONFIRMED");
    }

    const updated = await client.query(
      `UPDATE public.paisarule_owner_setup_invitations
       SET token_hash = $2,
           issued_at = clock_timestamp(),
           expires_at =
             clock_timestamp() + INTERVAL '24 hours',
           delivery_status = 'NOT_SENT',
           provider_message_id = NULL,
           updated_at = clock_timestamp()
       WHERE registration_intent_id = $1
         AND token_hash = $3
         AND delivery_status IN (
           'NOT_SENT',
           'DELIVERY_FAILED'
         )
         AND consumed_at IS NULL
         AND revoked_at IS NULL
         AND EXISTS (
           SELECT 1
           FROM public.paisarule_registration_applications a
           WHERE a.registration_intent_id = $1
             AND a.approval_status = 'APPROVED'
         )
         AND NOT EXISTS (
           SELECT 1
           FROM public.paisarule_owner_credentials c
           WHERE c.registration_intent_id = $1
         )
       RETURNING registration_intent_id`,
      [
        registrationIntentId,
        generated.tokenHash,
        expectedTokenHash
      ]
    );

    if (
      !updated ||
      !Array.isArray(updated.rows) ||
      updated.rows.length !== 1
    ) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return Object.freeze({
        success: false,
        status: "RECOVERY_UPDATE_NOT_CONFIRMED"
      });
    }

    // Construct URL before commit. A malformed setup
    // URL must not leave a newly rotated invitation.
    const setupUrl = buildOwnerSetupUrl(generated.token);

    if (
      typeof setupUrl !== "string" ||
      !setupUrl.startsWith("https://")
    ) {
      throw new Error("SECURE_SETUP_URL_REQUIRED");
    }

    await client.query("COMMIT");
    transactionStarted = false;

    // This URL is deliberately returned only once in
    // trusted process memory, never persisted or logged.
    // The caller must not return it in a public response.
    return Object.freeze({
      success: true,
      status: "INVITATION_REISSUED",
      registrationIntentId,
      setupUrl,
      deliveryStatus: "NOT_SENT"
    });
  } catch {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Never claim success on an uncertain transaction.
      }
    }

    throw new Error(
      "INVITATION_RECOVERY_FAILED_OR_UNCONFIRMED"
    );
  } finally {
    client.release();
  }
}

module.exports = Object.freeze({
  recoverApprovedOwnerInvitation
});