"use strict";

const {
  matchSavedRegistrationProfile
} = require("./registrationSubmitRecoveryProfile");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const DENIED = Object.freeze({
  status: "RECOVERY_DENIED"
});

function time(value) {
  if (
    typeof value !== "string" &&
    !(value instanceof Date)
  ) {
    return null;
  }

  const ms = new Date(value).getTime();

  return Number.isSafeInteger(ms) &&
    ms >= 0 ? ms : null;
}

function uuid(value) {
  return typeof value === "string" &&
    UUID.test(value);
}

/*
 * INTERNAL RECOVERY EVIDENCE READER.
 *
 * Requires an authenticated consumed intent,
 * existing Gmail lock order, and the same
 * checked-out PostgreSQL transaction.
 *
 * No new registration authority.
 * No INSERT, UPDATE or DELETE.
 * No public endpoint.
 *
 * Only PENDING applications are returned
 * by this first recovery contract.
 */

async function inspectRegistrationRecoveryEvidence({
  client,
  authorization,
  challengeId,
  submittedProfile
} = {}) {
  if (
    !client ||
    typeof client.query !== "function"
  ) {
    throw new Error("INVALID_DB_CLIENT");
  }

  if (
    !authorization ||
    authorization.status !==
      "RECOVERY_AUTHORIZED" ||
    !uuid(authorization.registrationIntentId) ||
    typeof authorization.email !== "string" ||
    !/^[a-z0-9._%+-]+@gmail\.com$/
      .test(authorization.email) ||
    !uuid(challengeId)
  ) {
    return DENIED;
  }

  const intent =
    authorization.registrationIntentId.toLowerCase();

  const gmail = authorization.email;
  const challenge = challengeId.toLowerCase();

  const result = await client.query(
    `SELECT
       a.registration_intent_id,
       a.owner_email,
       a.business_id,
       a.branch_id,
       a.approval_status,
       a.submitted_at,
       p.business_name,
       p.branch_area,
       p.owner_name,
       p.whatsapp,
       p.username,
       o.challenge_id,
       o.request_id,
       o.issued_at AS otp_issued_at,
       o.verified_at AS otp_verified_at,
       o.expires_at AS otp_expires_at,
       o.consumed_at AS otp_consumed_at,
       o.revoked_at AS otp_revoked_at,
       i.consumed_at AS intent_consumed_at,
       i.expires_at AS intent_expires_at,
       i.revoked_at AS intent_revoked_at,
       d.delivery_status,
       clock_timestamp() AS database_now
     FROM paisarule_registration_applications a
     JOIN paisarule_registration_intents i
       ON i.registration_intent_id =
          a.registration_intent_id
       AND i.email = a.owner_email
     JOIN paisarule_registration_application_profiles p
       ON p.registration_intent_id =
          a.registration_intent_id
     JOIN paisarule_registration_otp o
       ON o.registration_intent_id =
          a.registration_intent_id
       AND o.email = a.owner_email
     JOIN paisarule_otp_request_events d
       ON d.request_id = o.request_id
       AND d.challenge_id = o.challenge_id
     WHERE a.registration_intent_id = $1
       AND a.owner_email = $2
       AND o.challenge_id = $3
     FOR UPDATE OF o, a, p`,
    [intent, gmail, challenge]
  );

  if (
    !result ||
    !Array.isArray(result.rows)
  ) {
    throw new Error(
      "INVALID_RECOVERY_EVIDENCE_RESULT"
    );
  }

  if (result.rows.length === 0) {
    return DENIED;
  }

  if (result.rows.length !== 1) {
    throw new Error(
      "DUPLICATE_RECOVERY_EVIDENCE"
    );
  }

  const row = result.rows[0];

  if (
    row.registration_intent_id !== intent ||
    row.owner_email !== gmail ||
    row.challenge_id !== challenge ||
    !uuid(row.request_id) ||
    !uuid(row.business_id) ||
    !uuid(row.branch_id) ||
    row.business_id === row.branch_id ||
    row.approval_status !== "PENDING" ||
    row.delivery_status !== "SENT" ||
    row.otp_revoked_at !== null ||
    row.intent_revoked_at !== null
  ) {
    return DENIED;
  }

  const issued = time(row.otp_issued_at);
  const verified = time(row.otp_verified_at);
  const otpExpires = time(row.otp_expires_at);
  const otpConsumed = time(row.otp_consumed_at);
  const intentConsumed =
    time(row.intent_consumed_at);

  const intentExpires =
    time(row.intent_expires_at);

  const submitted = time(row.submitted_at);
  const now = time(row.database_now);

  if ([
    issued,
    verified,
    otpExpires,
    otpConsumed,
    intentConsumed,
    intentExpires,
    submitted,
    now
  ].some(value => value === null)) {
    return DENIED;
  }

  if (
    issued >= otpExpires ||
    verified < issued ||
    verified > otpExpires ||
    submitted < verified ||
    otpConsumed < submitted ||
    intentConsumed < otpConsumed ||
    intentConsumed >= intentExpires ||
    intentConsumed > now ||
    now >= intentExpires
  ) {
    return DENIED;
  }

  const profile =
    matchSavedRegistrationProfile({
      registrationIntentId: intent,
      submittedProfile,
      savedProfileRow: row
    });

  if (
    profile.status !==
      "RECOVERY_PROFILE_MATCHED"
  ) {
    return DENIED;
  }

  return Object.freeze({
    status: "RECOVERY_EVIDENCE_MATCHED",
    registrationIntentId: intent,
    businessId: row.business_id,
    branchId: row.branch_id
  });
}

module.exports = Object.freeze({
  inspectRegistrationRecoveryEvidence
});