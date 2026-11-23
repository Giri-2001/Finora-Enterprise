"use strict";

// PAISARULE D378
// Internal repository helper only.
// Caller owns BEGIN / COMMIT / ROLLBACK.
// Never expose this helper through a public route.
// Never treat this helper alone as Owner activation.

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const HASH =
  /^scrypt\$v1\$16384\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{86}$/;

async function insertOwnerCredentialForApprovedApplication({
  client,
  registrationIntentId,
  passwordHash
} = {}) {

  if (!client || typeof client.query !== "function") {
    throw new Error("DATABASE_CLIENT_REQUIRED");
  }

  if (
    typeof registrationIntentId !== "string" ||
    !UUID.test(registrationIntentId) ||
    typeof passwordHash !== "string" ||
    passwordHash.length > 512 ||
    !HASH.test(passwordHash)
  ) {
    return Object.freeze({
      status: "INVALID_INPUT"
    });
  }

  // No transaction is opened or committed here.
  // The trusted caller must run this inside its
  // existing verified provisioning transaction.

  const result = await client.query(
    `INSERT INTO public.paisarule_owner_credentials (
       registration_intent_id,
       password_hash,
       activated_at,
       created_at,
       updated_at
     )
     SELECT
       a.registration_intent_id,
       $2,
       clock_timestamp(),
       clock_timestamp(),
       clock_timestamp()
     FROM public.paisarule_registration_applications a
     WHERE a.registration_intent_id = $1
       AND a.approval_status = 'APPROVED'
       AND EXISTS (
         SELECT 1
         FROM public.paisarule_registration_application_profiles p
         WHERE p.registration_intent_id = a.registration_intent_id
       )
       AND EXISTS (
         SELECT 1
         FROM public.paisarule_owner_username_reservations u
         WHERE u.registration_intent_id = a.registration_intent_id
       )
     ON CONFLICT (registration_intent_id)
       DO NOTHING
     RETURNING registration_intent_id`,
    [
      registrationIntentId.toLowerCase(),
      passwordHash
    ]
  );

  if (
    result &&
    result.rowCount === 1 &&
    Array.isArray(result.rows) &&
    result.rows.length === 1 &&
    result.rows[0].registration_intent_id ===
      registrationIntentId.toLowerCase()
  ) {
    return Object.freeze({
      status: "CREDENTIAL_INSERTED"
    });
  }

  if (
    result &&
    result.rowCount === 0 &&
    Array.isArray(result.rows) &&
    result.rows.length === 0
  ) {
    return Object.freeze({
      status: "NOT_ELIGIBLE_OR_ALREADY_EXISTS"
    });
  }

  throw new Error("CREDENTIAL_INSERT_UNCONFIRMED");
}

module.exports = Object.freeze({
  insertOwnerCredentialForApprovedApplication
});