"use strict";

// PAISARULE C5-T2-R13-J5-F2-R9
// Trusted internal invitation issuance ONLY.
//
// No HTTP endpoint, email send or public export.
// This module is restricted to the isolated test DB.
//
// Caller must be authenticated and authorized.
// Only token HASH is persisted. Raw token is
// returned to the trusted caller in memory.
//
// Do not execute an actual issuance before the
// password setup endpoint and delivery workflow
// are ready. No resend/rotation is supported yet.

const {
  assertIsolatedRegistrationReviewClient
} = require("./registrationAdminReviewIsolationGuard");

const {
  createOwnerSetupToken,
  buildOwnerSetupUrl
} = require("./registrationOwnerSetupToken");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GMAIL =
  /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/i;

const USERNAME =
  /^[a-zA-Z0-9._-]{3,80}$/;

async function issueApprovedOwnerInvitation({
  pool,
  authorized,
  registrationIntentId
} = {}) {
  if (authorized !== true) {
    throw new Error("ADMIN_AUTHORIZATION_REQUIRED");
  }

  if (!pool || typeof pool.connect !== "function") {
    throw new Error("DATABASE_POOL_REQUIRED");
  }

  if (
    typeof registrationIntentId !== "string" ||
    !UUID.test(registrationIntentId)
  ) {
    throw new Error("INVALID_REGISTRATION_INTENT_ID");
  }

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    // Identity verification MUST happen on the same
    // connection before reading or writing Owner data.
    await assertIsolatedRegistrationReviewClient(client);

    // Application lock serializes competing issuance
    // calls for this registration.
    const result = await client.query(
      `SELECT
         a.registration_intent_id,
         a.approval_status,
         a.owner_email,
         p.business_name,
         p.branch_area,
         p.username,
         CASE WHEN i.registration_intent_id IS NOT NULL
           THEN TRUE ELSE FALSE END AS has_invitation,
         CASE WHEN c.registration_intent_id IS NOT NULL
           THEN TRUE ELSE FALSE END AS has_credentials
       FROM public.paisarule_registration_applications a
       INNER JOIN
         public.paisarule_registration_application_profiles p
         ON p.registration_intent_id =
            a.registration_intent_id
       LEFT JOIN
         public.paisarule_owner_setup_invitations i
         ON i.registration_intent_id =
            a.registration_intent_id
       LEFT JOIN
         public.paisarule_owner_credentials c
         ON c.registration_intent_id =
            a.registration_intent_id
       WHERE a.registration_intent_id = $1
       FOR UPDATE OF a`,
      [registrationIntentId]
    );

    if (result.rows.length !== 1) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return Object.freeze({
        success: false,
        status: "NOT_FOUND"
      });
    }

    const row = result.rows[0];

    if (row.approval_status !== "APPROVED") {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return Object.freeze({
        success: false,
        status: "APPROVAL_REQUIRED"
      });
    }

    if (row.has_credentials === true) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return Object.freeze({
        success: false,
        status: "ALREADY_ACTIVATED"
      });
    }

    if (row.has_invitation === true) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return Object.freeze({
        success: false,
        status: "INVITATION_ALREADY_EXISTS"
      });
    }

    const email = row.owner_email;
    const username = row.username;

    if (
      typeof email !== "string" ||
      email.length > 254 ||
      !GMAIL.test(email) ||
      typeof username !== "string" ||
      !USERNAME.test(username) ||
      typeof row.business_name !== "string" ||
      !row.business_name.trim() ||
      typeof row.branch_area !== "string" ||
      !row.branch_area.trim()
    ) {
      throw new Error("INVALID_OWNER_PROFILE");
    }

    const generated = createOwnerSetupToken();

    // Database clock is authoritative for expiry.
    // One invitation per registration.
    // No overwrite and no implicit token rotation.
    const inserted = await client.query(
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
       SELECT
         a.registration_intent_id,
         $2,
         clock_timestamp(),
         clock_timestamp() + INTERVAL '24 hours',
         'NOT_SENT',
         clock_timestamp(),
         clock_timestamp()
       FROM public.paisarule_registration_applications a
       WHERE a.registration_intent_id = $1
         AND a.approval_status = 'APPROVED'
         AND NOT EXISTS (
           SELECT 1
           FROM public.paisarule_owner_credentials c
           WHERE c.registration_intent_id =
                 a.registration_intent_id
         )
       ON CONFLICT (registration_intent_id)
         DO NOTHING
       RETURNING registration_intent_id, expires_at`,
      [
        registrationIntentId,
        generated.tokenHash
      ]
    );

    if (inserted.rows.length !== 1) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return Object.freeze({
        success: false,
        status: "INVITATION_ALREADY_EXISTS"
      });
    }

    await client.query("COMMIT");
    transactionStarted = false;

    // Sensitive invitation details are returned
    // ONLY to a future trusted email orchestrator.
    // They must NEVER be logged or sent to a
    // public registration endpoint.
    return Object.freeze({
      success: true,
      status: "INVITATION_CREATED",
      registrationIntentId,
      email,
      businessName: row.business_name,
      branchName: row.branch_area,
      username,
      setupUrl: buildOwnerSetupUrl(generated.token),
      expiresAt: inserted.rows[0].expires_at
    });
  } catch {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Never reveal SQL internals.
      }
    }

    throw new Error(
      "OWNER_INVITATION_FAILED_OR_UNCONFIRMED"
    );
  } finally {
    client.release();
  }
}

module.exports = Object.freeze({
  issueApprovedOwnerInvitation
});