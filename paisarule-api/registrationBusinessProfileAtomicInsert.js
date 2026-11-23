"use strict";

const {
  validateRegistrationBusinessProfile
} = require("./registrationBusinessProfileContract");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/*
 * INTERNAL TRANSACTION PARTICIPANT ONLY.
 *
 * Must be called by the authoritative Final Save service
 * after the parent PENDING application INSERT, using
 * the SAME checked-out PostgreSQL client and transaction.
 *
 * No BEGIN, COMMIT, ROLLBACK or pool.connect here.
 *
 * Database constraints remain authoritative.
 * Username uniqueness against already active accounts
 * needs a separate shared registry integration.
 */

async function insertRegistrationBusinessProfile({
  client,
  registrationIntentId,
  profile
}) {
  if (!client || typeof client.query !== "function") {
    throw new TypeError("INVALID_DB_CLIENT");
  }

  if (
    typeof registrationIntentId !== "string" ||
    !UUID.test(registrationIntentId)
  ) {
    return Object.freeze({
      status: "INVALID_REGISTRATION_REFERENCE"
    });
  }

  const checked = validateRegistrationBusinessProfile(
    profile
  );

  if (!checked.ok) {
    return Object.freeze({
      status: "INVALID_BUSINESS_PROFILE",
      field: checked.field
    });
  }

  const p = checked.value;
  const intent = registrationIntentId.toLowerCase();

  // Parameterized SQL only. No dynamic identifiers.
  const result = await client.query(
    `INSERT INTO paisarule_registration_application_profiles (
       registration_intent_id,
       business_name,
       branch_area,
       owner_name,
       whatsapp,
       username
     )
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING registration_intent_id, username`,
    [
      intent,
      p.businessName,
      p.branchArea,
      p.ownerName,
      p.whatsapp,
      p.username
    ]
  );

  if (
    !result ||
    result.rowCount !== 1 ||
    !Array.isArray(result.rows) ||
    result.rows.length !== 1 ||
    result.rows[0].registration_intent_id !== intent ||
    result.rows[0].username !== p.username
  ) {
    throw new Error("PROFILE_INSERT_CONFLICT");
  }

  return Object.freeze({
    status: "INSERTED",
    registrationIntentId: intent
  });
}

module.exports = Object.freeze({
  insertRegistrationBusinessProfile
});