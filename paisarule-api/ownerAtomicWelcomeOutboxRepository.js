"use strict";

/*
 * PAISARULE D511
 *
 * Atomic invitation + encrypted welcome outbox.
 *
 * Source-only. Not production wired.
 * Requires separately reviewed outbox migration.
 *
 * Critical invariant:
 * invitation INSERT and encrypted outbox INSERT
 * succeed or fail in the SAME transaction.
 *
 * Raw setup token is not returned to callers.
 *
 * Current isolation guard intentionally permits
 * only the isolated development database.
 */

const {
  assertIsolatedRegistrationReviewClient
} = require("./registrationAdminReviewIsolationGuard");

const {
  createOwnerSetupToken,
  buildOwnerSetupUrl
} = require("./registrationOwnerSetupToken");

const {
  encryptWelcomePayload
} = require("./ownerWelcomeOutboxCrypto");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GMAIL =
  /^[^@\s]+@gmail\.com$/i;

async function createAtomicWelcomeInvitation({
  pool,
  authorized,
  registrationIntentId,
  encryptionKey,
  keyId,
  isolationGuard = assertIsolatedRegistrationReviewClient,
  loadApprovedProfile
} = {}) {
  if (authorized !== true) {
    return Object.freeze({
      success: false,
      status: "UNAUTHORIZED"
    });
  }

  if (
    typeof registrationIntentId !== "string" ||
    !UUID.test(registrationIntentId)
  ) {
    return Object.freeze({
      success: false,
      status: "INVALID_REGISTRATION_ID"
    });
  }

  if (
    !pool ||
    typeof pool.connect !== "function" ||
    typeof isolationGuard !== "function" ||
    typeof loadApprovedProfile !== "function" ||
    !Buffer.isBuffer(encryptionKey) ||
    encryptionKey.length !== 32 ||
    typeof keyId !== "string" ||
    !/^[A-Za-z0-9_-]{1,32}$/.test(keyId)
  ) {
    throw new Error("ATOMIC_OUTBOX_DEPENDENCIES_INVALID");
  }

  const client = await pool.connect();
  let inTransaction = false;

  try {
    await client.query("BEGIN");
    inTransaction = true;

    await isolationGuard(client);

    const result = await client.query(
      `SELECT registration_intent_id,
              approval_status
       FROM public.paisarule_registration_applications
       WHERE registration_intent_id = $1
       FOR UPDATE`,
      [registrationIntentId]
    );

    if (
      !result ||
      !Array.isArray(result.rows) ||
      result.rows.length !== 1 ||
      result.rows[0].approval_status !== "APPROVED"
    ) {
      await client.query("ROLLBACK");
      inTransaction = false;

      return Object.freeze({
        success: false,
        status: "APPROVAL_NOT_CONFIRMED"
      });
    }

    /*
     * Profile reader MUST use this same locked
     * transaction connection and authoritative
     * registration data, not request-body claims.
     */
    const profile = await loadApprovedProfile(
      client,
      registrationIntentId
    );

    if (
      !profile ||
      profile.approvalStatus !== "APPROVED" ||
      typeof profile.email !== "string" ||
      !GMAIL.test(profile.email)
    ) {
      throw new Error("APPROVED_PROFILE_UNCONFIRMED");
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
      throw new Error("OWNER_CHECK_UNCONFIRMED");
    }

    if (existingOwner.rows.length !== 0) {
      await client.query("ROLLBACK");
      inTransaction = false;

      return Object.freeze({
        success: false,
        status: "OWNER_ALREADY_ACTIVATED"
      });
    }

    /*
     * Use the DB clock for both the token expiry
     * persisted in PostgreSQL and encrypted payload.
     */
    const clock = await client.query(
      "SELECT clock_timestamp() AS db_now"
    );

    if (
      !clock ||
      !Array.isArray(clock.rows) ||
      clock.rows.length !== 1
    ) {
      throw new Error("DATABASE_CLOCK_UNCONFIRMED");
    }

    const dbNow = new Date(clock.rows[0].db_now);

    if (!Number.isFinite(dbNow.getTime())) {
      throw new Error("DATABASE_CLOCK_INVALID");
    }

    const expiresAt = new Date(
      dbNow.getTime() + 24 * 60 * 60 * 1000
    ).toISOString();

    const invitation = createOwnerSetupToken();

    if (
      !invitation ||
      typeof invitation.token !== "string" ||
      typeof invitation.tokenHash !== "string" ||
      !/^[0-9a-f]{64}$/.test(invitation.tokenHash)
    ) {
      throw new Error("INVITATION_TOKEN_INVALID");
    }

    const setupUrl = buildOwnerSetupUrl(
      invitation.token
    );

    const envelope = encryptWelcomePayload({
      key: encryptionKey,
      keyId,
      payload: {
        registrationIntentId,
        setupUrl,
        recipientEmail: profile.email,
        expiresAt
      }
    });

    /*
     * INSERT #1: one setup invitation.
     * Existing invitation is never overwritten.
     */
    const insertedInvitation = await client.query(
      `INSERT INTO
         public.paisarule_owner_setup_invitations (
           registration_intent_id,
           token_hash,
           issued_at,
           expires_at,
           delivery_status,
           created_at,
           updated_at
         )
       VALUES (
         $1, $2, $3, $4,
         'NOT_SENT',
         clock_timestamp(),
         clock_timestamp()
       )
       ON CONFLICT (registration_intent_id)
       DO NOTHING
       RETURNING registration_intent_id`,
      [
        registrationIntentId,
        invitation.tokenHash,
        dbNow.toISOString(),
        expiresAt
      ]
    );

    if (
      !insertedInvitation ||
      !Array.isArray(insertedInvitation.rows) ||
      insertedInvitation.rows.length !== 1
    ) {
      await client.query("ROLLBACK");
      inTransaction = false;

      return Object.freeze({
        success: false,
        status: "INVITATION_ALREADY_EXISTS"
      });
    }

    /*
     * INSERT #2: durable encrypted payload.
     * Migration must exist before this function runs.
     */
    const insertedOutbox = await client.query(
      `INSERT INTO
         public.paisarule_owner_welcome_outbox (
           registration_intent_id,
           encrypted_payload,
           delivery_status,
           created_at,
           updated_at
         )
       VALUES (
         $1, $2::jsonb, 'NOT_SENT',
         clock_timestamp(),
         clock_timestamp()
       )
       ON CONFLICT (registration_intent_id)
       DO NOTHING
       RETURNING registration_intent_id`,
      [
        registrationIntentId,
        JSON.stringify(envelope)
      ]
    );

    if (
      !insertedOutbox ||
      !Array.isArray(insertedOutbox.rows) ||
      insertedOutbox.rows.length !== 1
    ) {
      throw new Error("OUTBOX_INSERT_UNCONFIRMED");
    }

    /*
     * No COMMIT before both inserts succeed.
     * Never expose setup URL in return values.
     */
    await client.query("COMMIT");
    inTransaction = false;

    return Object.freeze({
      success: true,
      status: "INVITATION_AND_OUTBOX_COMMITTED",
      registrationIntentId
    });
  } catch {
    if (inTransaction) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Unknown transaction outcome must fail closed.
      }
    }

    throw new Error(
      "ATOMIC_INVITATION_OUTBOX_FAILED_OR_UNCONFIRMED"
    );
  } finally {
    client.release();
  }
}

module.exports = Object.freeze({
  createAtomicWelcomeInvitation
});