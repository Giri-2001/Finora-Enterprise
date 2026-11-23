"use strict";

// PAISARULE D384
//
// Internal Business/Branch provisioning helper.
// Caller owns the transaction and must rollback
// if any step does not return the expected result.
//
// The schema must be migrated and verified before use.
// Both rows are always created LOCKED.
// This helper does not activate an Owner or subscription.

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function provisionRegistrationBusinessAndBranch({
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
    return Object.freeze({ status: "INVALID_REGISTRATION" });
  }

  const intent = registration.registrationIntentId.toLowerCase();
  const business = registration.businessId.toLowerCase();
  const branch = registration.branchId.toLowerCase();

  // Insert only the identities issued by Registration Final Save.
  // Application and Profile must exist on the same transaction.
  const businessResult = await client.query(
    `INSERT INTO public.paisarule_businesses (
       business_id,
       registration_intent_id,
       access_status
     )
     SELECT
       a.business_id,
       a.registration_intent_id,
       'LOCKED'
     FROM public.paisarule_registration_applications a
     WHERE a.registration_intent_id = $1
       AND a.business_id = $2
       AND a.branch_id = $3
       AND a.approval_status = 'PENDING'
       AND EXISTS (
         SELECT 1
         FROM public.paisarule_registration_application_profiles p
         WHERE p.registration_intent_id = a.registration_intent_id
       )
     ON CONFLICT DO NOTHING
     RETURNING business_id, registration_intent_id`,
    [intent, business, branch]
  );

  if (
    !businessResult ||
    businessResult.rowCount !== 1 ||
    !Array.isArray(businessResult.rows) ||
    businessResult.rows.length !== 1 ||
    businessResult.rows[0].business_id !== business ||
    businessResult.rows[0].registration_intent_id !== intent
  ) {
    throw new Error("BUSINESS_PROVISIONING_UNCONFIRMED");
  }

  const branchResult = await client.query(
    `INSERT INTO public.paisarule_branches (
       branch_id,
       business_id,
       registration_intent_id,
       access_status
     )
     SELECT
       a.branch_id,
       b.business_id,
       b.registration_intent_id,
       'LOCKED'
     FROM public.paisarule_registration_applications a
     INNER JOIN public.paisarule_businesses b
       ON b.registration_intent_id = a.registration_intent_id
      AND b.business_id = a.business_id
     WHERE a.registration_intent_id = $1
       AND a.business_id = $2
       AND a.branch_id = $3
       AND b.access_status = 'LOCKED'
     ON CONFLICT DO NOTHING
     RETURNING branch_id, business_id`,
    [intent, business, branch]
  );

  if (
    !branchResult ||
    branchResult.rowCount !== 1 ||
    !Array.isArray(branchResult.rows) ||
    branchResult.rows.length !== 1 ||
    branchResult.rows[0].branch_id !== branch ||
    branchResult.rows[0].business_id !== business
  ) {
    throw new Error("BRANCH_PROVISIONING_UNCONFIRMED");
  }

  return Object.freeze({
    status: "BUSINESS_BRANCH_PROVISIONED"
  });
}

module.exports = Object.freeze({
  provisionRegistrationBusinessAndBranch
});