"use strict";

// PAISARULE D387
//
// Trusted internal self-registration transition.
//
// Call ONLY after successful OTP/Intent consumption
// and Business/Branch provisioning in the SAME
// PostgreSQL transaction.
//
// This function does not own BEGIN/COMMIT/ROLLBACK.
//
// Requires future reviewed schema support for
// approval_status = SELF_REGISTERED.
//
// NOT a public API endpoint.
// NOT production-ready before schema migration,
// database privilege review and integration tests.

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function transitionVerifiedSelfRegistration({
  client,
  registration
} = {}) {

  if (!client || typeof client.query !== "function") {
    throw new Error("DATABASE_CLIENT_REQUIRED");
  }

  if (
    !registration ||
    typeof registration.registrationIntentId !== "string" ||
    !UUID.test(registration.registrationIntentId) ||
    typeof registration.businessId !== "string" ||
    !UUID.test(registration.businessId) ||
    typeof registration.branchId !== "string" ||
    !UUID.test(registration.branchId)
  ) {
    return Object.freeze({
      status: "INVALID_REGISTRATION"
    });
  }

  const intent = registration.registrationIntentId.toLowerCase();
  const business = registration.businessId.toLowerCase();
  const branch = registration.branchId.toLowerCase();

  // The UPDATE is conditional and row-atomic.
  //
  // All referenced rows must exist in the
  // same transaction before this statement.
  //
  // Both Business and Branch must remain LOCKED.
  //
  // Existing Admin APPROVED/REJECTED applications
  // are never eligible for this transition.

  const result = await client.query(
    `UPDATE public.paisarule_registration_applications a
     SET approval_status = 'SELF_REGISTERED',
         updated_at = clock_timestamp()
     WHERE a.registration_intent_id = $1
       AND a.business_id = $2
       AND a.branch_id = $3
       AND a.approval_status = 'PENDING'
       AND a.reviewed_at IS NULL
       AND a.reviewed_by IS NULL
       AND a.decline_reason IS NULL

       AND EXISTS (
         SELECT 1
         FROM public.paisarule_registration_intents i
         WHERE i.registration_intent_id =
               a.registration_intent_id
           AND i.email = a.owner_email
           AND i.consumed_at IS NOT NULL
           AND i.revoked_at IS NULL
       )

       AND EXISTS (
         SELECT 1
         FROM public.paisarule_registration_otp o
         WHERE o.registration_intent_id =
               a.registration_intent_id
           AND o.email = a.owner_email
           AND o.verified_at IS NOT NULL
           AND o.verified_at <= o.expires_at
           AND o.consumed_at IS NOT NULL
           AND o.revoked_at IS NULL
       )

       AND EXISTS (
         SELECT 1
         FROM public.paisarule_registration_application_profiles p
         WHERE p.registration_intent_id =
               a.registration_intent_id
       )

       AND EXISTS (
         SELECT 1
         FROM public.paisarule_owner_username_reservations u
         WHERE u.registration_intent_id =
               a.registration_intent_id
           AND u.reservation_status = 'PENDING'
       )

       AND EXISTS (
         SELECT 1
         FROM public.paisarule_businesses b
         WHERE b.registration_intent_id =
               a.registration_intent_id
           AND b.business_id = a.business_id
           AND b.access_status = 'LOCKED'
       )

       AND EXISTS (
         SELECT 1
         FROM public.paisarule_branches br
         WHERE br.registration_intent_id =
               a.registration_intent_id
           AND br.business_id = a.business_id
           AND br.branch_id = a.branch_id
           AND br.access_status = 'LOCKED'
       )

     RETURNING a.registration_intent_id,
               a.approval_status`,
    [intent, business, branch]
  );

  if (
    result &&
    result.rowCount === 1 &&
    Array.isArray(result.rows) &&
    result.rows.length === 1 &&
    result.rows[0].registration_intent_id === intent &&
    result.rows[0].approval_status === "SELF_REGISTERED"
  ) {
    return Object.freeze({
      status: "SELF_REGISTRATION_VERIFIED"
    });
  }

  if (
    result &&
    result.rowCount === 0 &&
    Array.isArray(result.rows) &&
    result.rows.length === 0
  ) {
    return Object.freeze({
      status: "NOT_ELIGIBLE"
    });
  }

  throw new Error("SELF_REGISTRATION_TRANSITION_UNCONFIRMED");
}

module.exports = Object.freeze({
  transitionVerifiedSelfRegistration
});