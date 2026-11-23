"use strict";

// PAISARULE D389
//
// Trusted internal activation helper.
// The caller owns BEGIN / COMMIT / ROLLBACK.
//
// Preconditions:
// 1. OTP/Intent verified and consumed.
// 2. Business/Branch provisioned LOCKED.
// 3. Trusted transition to SELF_REGISTERED completed.
// 4. Password hash created by ownerPasswordSecurity.
//
// No Admin approval impersonation.
// No subscription access is granted here.
// Never expose this helper as a public HTTP route.

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const HASH =
  /^scrypt\$v1\$16384\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{86}$/;

async function activateSelfRegisteredOwner({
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
    return Object.freeze({ status: "INVALID_INPUT" });
  }

  const intent = registrationIntentId.toLowerCase();

  // The same transaction must already have completed
  // the verified SELF_REGISTERED status transition.
  // Credentials cannot be inserted for PENDING,
  // REJECTED, or Admin APPROVED applications.

  const credential = await client.query(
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
       AND a.approval_status = 'SELF_REGISTERED'

       AND EXISTS (
         SELECT 1
         FROM public.paisarule_registration_application_profiles p
         WHERE p.registration_intent_id = a.registration_intent_id
       )

       AND EXISTS (
         SELECT 1
         FROM public.paisarule_owner_username_reservations u
         WHERE u.registration_intent_id = a.registration_intent_id
           AND u.reservation_status = 'PENDING'
       )

       AND EXISTS (
         SELECT 1
         FROM public.paisarule_businesses b
         INNER JOIN public.paisarule_branches br
           ON br.business_id = b.business_id
          AND br.registration_intent_id = b.registration_intent_id
         WHERE b.registration_intent_id = a.registration_intent_id
           AND b.business_id = a.business_id
           AND br.branch_id = a.branch_id
           AND b.access_status = 'LOCKED'
           AND br.access_status = 'LOCKED'
       )

     ON CONFLICT (registration_intent_id) DO NOTHING
     RETURNING registration_intent_id`,
    [intent, passwordHash]
  );

  if (
    !credential ||
    credential.rowCount !== 1 ||
    !Array.isArray(credential.rows) ||
    credential.rows.length !== 1 ||
    credential.rows[0].registration_intent_id !== intent
  ) {
    throw new Error("SELF_OWNER_CREDENTIAL_INSERT_FAILED");
  }

  // Activate only the reserved username belonging
  // to the same verified self-registered Owner.
  //
  // Both statements must commit or roll back together.

  const username = await client.query(
    `UPDATE public.paisarule_owner_username_reservations u
     SET reservation_status = 'ACTIVE',
         updated_at = clock_timestamp()
     WHERE u.registration_intent_id = $1
       AND u.reservation_status = 'PENDING'

       AND EXISTS (
         SELECT 1
         FROM public.paisarule_registration_applications a
         INNER JOIN public.paisarule_owner_credentials c
           ON c.registration_intent_id = a.registration_intent_id
         WHERE a.registration_intent_id = u.registration_intent_id
           AND a.approval_status = 'SELF_REGISTERED'
       )

     RETURNING registration_intent_id, username`,
    [intent]
  );

  if (
    !username ||
    username.rowCount !== 1 ||
    !Array.isArray(username.rows) ||
    username.rows.length !== 1 ||
    username.rows[0].registration_intent_id !== intent ||
    typeof username.rows[0].username !== "string" ||
    username.rows[0].username.length === 0
  ) {
    throw new Error("SELF_OWNER_USERNAME_ACTIVATION_FAILED");
  }

  // Do not return the password hash or any secret.
  return Object.freeze({
    status: "CREDENTIAL_INSERTED"
  });
}

module.exports = Object.freeze({
  activateSelfRegisteredOwner
});