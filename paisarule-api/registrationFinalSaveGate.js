"use strict";

const { normalizeGmail } =
  require("./registrationOtpVerification");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validTime(value) {
  if (value === null || value === undefined) {
    return null;
  }

  const time = new Date(value).getTime();

  return Number.isSafeInteger(time) && time >= 0
    ? time
    : null;
}

/*
 * INTERNAL FINAL SAVE GATE ONLY.
 *
 * Caller MUST already be in ONE PostgreSQL
 * transaction with:
 *
 * 1. Gmail advisory transaction lock.
 * 2. Gmail security row lock.
 * 3. Authorized Registration Intent row lock.
 *
 * Caller must have authenticated the exact
 * bearer token via authorizeRegistrationIntent.
 *
 * This function does NOT authenticate bearer
 * tokens and must NEVER become a public route.
 *
 * The returned READY state is valid only while
 * the SAME PostgreSQL transaction stays open.
 *
 * No BEGIN, COMMIT, ROLLBACK or UPDATE here.
 */
async function inspectVerifiedOtpForFinalSave({
  client,
  registrationIntentId,
  email,
  challengeId
}) {
  if (!client || typeof client.query !== "function") {
    throw new Error("INVALID_DB_CLIENT");
  }

  const gmail = normalizeGmail(email);

  if (!gmail ||
      typeof registrationIntentId !== "string" ||
      !UUID.test(registrationIntentId) ||
      typeof challengeId !== "string" ||
      !UUID.test(challengeId)) {
    return { status: "INVALID_REQUEST" };
  }

  const intent = registrationIntentId.toLowerCase();
  const challenge = challengeId.toLowerCase();

  const result = await client.query(
    `SELECT
       otp.registration_intent_id,
       otp.email,
       otp.challenge_id,
       otp.request_id,
       otp.issued_at,
       otp.expires_at,
       otp.verified_at,
       otp.consumed_at,
       otp.revoked_at,
       delivery.delivery_status,
       clock_timestamp() AS database_now
     FROM paisarule_registration_otp AS otp
     LEFT JOIN paisarule_otp_request_events AS delivery
       ON delivery.request_id = otp.request_id
      AND delivery.challenge_id = otp.challenge_id
     WHERE otp.registration_intent_id = $1
       AND otp.email = $2
       AND otp.challenge_id = $3
     FOR UPDATE OF otp`,
    [intent, gmail, challenge]
  );

  if (!result || !Array.isArray(result.rows)) {
    throw new Error("INVALID_FINAL_SAVE_QUERY_RESULT");
  }

  if (result.rows.length === 0) {
    return { status: "NOT_FOUND" };
  }

  if (result.rows.length !== 1) {
    throw new Error("DUPLICATE_FINAL_SAVE_ROWS");
  }

  const row = result.rows[0];

  if (row.registration_intent_id !== intent ||
      row.email !== gmail ||
      row.challenge_id !== challenge ||
      typeof row.request_id !== "string" ||
      !UUID.test(row.request_id)) {
    throw new Error("FINAL_SAVE_SCOPE_MISMATCH");
  }

  if (row.delivery_status !== "SENT") {
    return { status: "DELIVERY_NOT_CONFIRMED" };
  }

  if (row.revoked_at != null) {
    return { status: "REVOKED" };
  }

  if (row.consumed_at != null) {
    return { status: "ALREADY_CONSUMED" };
  }

  if (row.verified_at == null) {
    return { status: "NOT_VERIFIED" };
  }

  const issuedAt = validTime(row.issued_at);
  const verifiedAt = validTime(row.verified_at);
  const expiresAt = validTime(row.expires_at);
  const databaseNow = validTime(row.database_now);

  if (issuedAt === null ||
      verifiedAt === null ||
      expiresAt === null ||
      databaseNow === null ||
      issuedAt >= expiresAt ||
      verifiedAt < issuedAt ||
      verifiedAt > expiresAt ||
      verifiedAt > databaseNow) {
    throw new Error("INVALID_OTP_VERIFICATION_TIMELINE");
  }

  // A code verified within its original lifetime
  // can remain eligible for final registration
  // while its separate Registration Intent is
  // still active. The caller checks intent expiry.
  //
  // This is a draft policy; review before launch.
  return {
    status: "READY",
    registrationIntentId: intent,
    email: gmail,
    challengeId: challenge,
    requestId: row.request_id
  };
}

module.exports = {
  inspectVerifiedOtpForFinalSave
};