"use strict";

// PAISARULE C5-T2-R13-J5-F2-R8-B
//
// Isolated-test Owner activation repository.
// No public HTTP routes, email sending or login sessions.
// Never log or return raw token, password or password hash.
//
// Preconditions:
// - Invitation was issued by a trusted Admin workflow.
// - Only the token HASH was persisted.
// - Registration was approved.
// - PostgreSQL connection identity must be isolated.
//
// Atomic success:
// - Create one Owner credential.
// - Consume one invitation.
// - Commit both or neither.
//
// The same-connection DB guard is mandatory.

const {
  assertIsolatedRegistrationReviewClient
} = require("./registrationAdminReviewIsolationGuard");

const {
  hashOwnerSetupToken
} = require("./registrationOwnerSetupToken");

const {
  hashOwnerPassword
} = require("./ownerPasswordSecurity");

const HASH = /^[0-9a-f]{64}$/;

async function activateApprovedOwner({
  pool,
  token,
  password
} = {}) {
  if (!pool || typeof pool.connect !== "function") {
    throw new Error("DATABASE_POOL_REQUIRED");
  }

  let tokenHash;

  try {
    tokenHash = hashOwnerSetupToken(token);
  } catch {
    return Object.freeze({
      success: false,
      status: "INVALID_OR_EXPIRED_SETUP"
    });
  }

  // Validate and hash before opening a DB transaction.
  // The plaintext password is never stored or logged.
  const passwordHash = await hashOwnerPassword(password);

  if (!HASH.test(tokenHash)) {
    throw new Error("INVALID_TOKEN_HASH");
  }

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    // Mandatory identity check on THIS SAME connection.
    // Must pass before selecting or modifying Owner data.
    await assertIsolatedRegistrationReviewClient(client);

    const selected = await client.query(
      `SELECT
         i.registration_intent_id,
         i.expires_at,
         i.consumed_at,
         i.revoked_at,
         a.approval_status
       FROM public.paisarule_owner_setup_invitations i
       INNER JOIN
         public.paisarule_registration_applications a
         ON a.registration_intent_id =
            i.registration_intent_id
       WHERE i.token_hash = $1
       FOR UPDATE OF i, a`,
      [tokenHash]
    );

    if (selected.rows.length !== 1) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return Object.freeze({
        success: false,
        status: "INVALID_OR_EXPIRED_SETUP"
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
        status: "INVALID_OR_EXPIRED_SETUP"
      });
    }

    // Credential primary key blocks second activation.
    // ON CONFLICT never overwrites an existing password.
    const inserted = await client.query(
      `INSERT INTO
         public.paisarule_owner_credentials (
           registration_intent_id,
           password_hash,
           activated_at,
           created_at,
           updated_at
         )
       SELECT
         i.registration_intent_id,
         $2,
         clock_timestamp(),
         clock_timestamp(),
         clock_timestamp()
       FROM public.paisarule_owner_setup_invitations i
       INNER JOIN
         public.paisarule_registration_applications a
         ON a.registration_intent_id =
            i.registration_intent_id
       WHERE i.registration_intent_id = $1
         AND i.token_hash = $3
         AND i.consumed_at IS NULL
         AND i.revoked_at IS NULL
         AND i.expires_at > clock_timestamp()
         AND a.approval_status = 'APPROVED'
       ON CONFLICT (registration_intent_id)
         DO NOTHING
       RETURNING registration_intent_id`,
      [
        row.registration_intent_id,
        passwordHash,
        tokenHash
      ]
    );

    if (inserted.rows.length !== 1) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return Object.freeze({
        success: false,
        status: "INVALID_OR_EXPIRED_SETUP"
      });
    }

    const consumed = await client.query(
      `UPDATE public.paisarule_owner_setup_invitations
       SET consumed_at = clock_timestamp(),
           updated_at = clock_timestamp()
       WHERE registration_intent_id = $1
         AND token_hash = $2
         AND consumed_at IS NULL
         AND revoked_at IS NULL
         AND expires_at > clock_timestamp()
       RETURNING registration_intent_id`,
      [
        row.registration_intent_id,
        tokenHash
      ]
    );

    if (consumed.rows.length !== 1) {
      // Rolls back credential INSERT as well.
      await client.query("ROLLBACK");
      transactionStarted = false;

      return Object.freeze({
        success: false,
        status: "INVALID_OR_EXPIRED_SETUP"
      });
    }

    await client.query("COMMIT");
    transactionStarted = false;

    return Object.freeze({
      success: true,
      status: "OWNER_ACTIVATED"
    });
  } catch {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Original error outcome takes precedence.
      }
    }

    // Do not expose SQL internals or sensitive data.
    throw new Error(
      "OWNER_ACTIVATION_FAILED_OR_UNCONFIRMED"
    );
  } finally {
    client.release();
  }
}

module.exports = Object.freeze({
  activateApprovedOwner
});