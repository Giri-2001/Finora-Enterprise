"use strict";

// PAISARULE D392
//
// Trusted internal, same-transaction access verification.
//
// Verifies:
// - Registration is SELF_REGISTERED
// - Owner credentials exist
// - Username reservation is ACTIVE
// - Business and Branch both remain LOCKED
//
// This is NOT a subscription entitlement check.
// It does NOT grant access or update any record.
// Caller owns the PostgreSQL transaction.

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function verifyLockedSelfRegisteredOwner({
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

  const result = await client.query(
    `SELECT
       a.registration_intent_id,
       b.business_id,
       br.branch_id,
       b.access_status AS business_access,
       br.access_status AS branch_access
     FROM public.paisarule_registration_applications a
     INNER JOIN public.paisarule_businesses b
       ON b.registration_intent_id = a.registration_intent_id
      AND b.business_id = a.business_id
     INNER JOIN public.paisarule_branches br
       ON br.registration_intent_id = a.registration_intent_id
      AND br.business_id = b.business_id
      AND br.branch_id = a.branch_id
     WHERE a.registration_intent_id = $1
       AND a.business_id = $2
       AND a.branch_id = $3
       AND a.approval_status = 'SELF_REGISTERED'
       AND b.access_status = 'LOCKED'
       AND br.access_status = 'LOCKED'
       AND EXISTS (
         SELECT 1
         FROM public.paisarule_owner_credentials c
         WHERE c.registration_intent_id = a.registration_intent_id
       )
       AND EXISTS (
         SELECT 1
         FROM public.paisarule_owner_username_reservations u
         WHERE u.registration_intent_id = a.registration_intent_id
           AND u.reservation_status = 'ACTIVE'
       )
     FOR UPDATE OF b, br`,
    [intent, business, branch]
  );

  if (
    result &&
    result.rowCount === 1 &&
    Array.isArray(result.rows) &&
    result.rows.length === 1 &&
    result.rows[0].registration_intent_id === intent &&
    result.rows[0].business_id === business &&
    result.rows[0].branch_id === branch &&
    result.rows[0].business_access === "LOCKED" &&
    result.rows[0].branch_access === "LOCKED"
  ) {
    return Object.freeze({
      status: "LOCKED_REGISTRATION_VERIFIED"
    });
  }

  if (
    result &&
    result.rowCount === 0 &&
    Array.isArray(result.rows) &&
    result.rows.length === 0
  ) {
    return Object.freeze({
      status: "REGISTRATION_NOT_ELIGIBLE"
    });
  }

  throw new Error("LOCKED_ACCESS_VERIFICATION_UNCONFIRMED");
}

module.exports = Object.freeze({
  verifyLockedSelfRegisteredOwner
});