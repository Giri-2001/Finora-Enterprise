"use strict";

const {
  validateRegistrationBusinessProfile
} = require("./registrationBusinessProfileContract");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const DENIED = Object.freeze({
  status: "RECOVERY_PROFILE_DENIED"
});

const MATCHED = Object.freeze({
  status: "RECOVERY_PROFILE_MATCHED"
});

/*
 * Internal comparison helper only.
 *
 * This does not authenticate an Owner,
 * query PostgreSQL, grant access,
 * or authorize registration creation.
 *
 * Caller must obtain savedProfileRow
 * from the authoritative database within
 * the authenticated recovery transaction.
 *
 * Never return profile data on mismatch.
 */

function matchSavedRegistrationProfile({
  registrationIntentId,
  submittedProfile,
  savedProfileRow
} = {}) {
  if (
    typeof registrationIntentId !== "string" ||
    !UUID.test(registrationIntentId)
  ) {
    return DENIED;
  }

  const intent =
    registrationIntentId.toLowerCase();

  const submitted =
    validateRegistrationBusinessProfile(
      submittedProfile
    );

  if (!submitted.ok) {
    return DENIED;
  }

  if (
    !savedProfileRow ||
    typeof savedProfileRow !== "object" ||
    Array.isArray(savedProfileRow)
  ) {
    return DENIED;
  }

  if (
    savedProfileRow.registration_intent_id
      !== intent
  ) {
    return DENIED;
  }

  const persisted = {
    businessName:
      savedProfileRow.business_name,

    branchArea:
      savedProfileRow.branch_area,

    ownerName:
      savedProfileRow.owner_name,

    whatsapp:
      savedProfileRow.whatsapp,

    username:
      savedProfileRow.username
  };

  const checked =
    validateRegistrationBusinessProfile(
      persisted
    );

  if (!checked.ok) {
    return DENIED;
  }

  const fields = [
    "businessName",
    "branchArea",
    "ownerName",
    "whatsapp",
    "username"
  ];

  for (const field of fields) {
    // Persisted values must already be canonical.
    if (
      persisted[field] !== checked.value[field]
    ) {
      return DENIED;
    }

    // Compare the normalized submitted values.
    if (
      submitted.value[field]
        !== persisted[field]
    ) {
      return DENIED;
    }
  }

  return MATCHED;
}

module.exports = Object.freeze({
  matchSavedRegistrationProfile
});