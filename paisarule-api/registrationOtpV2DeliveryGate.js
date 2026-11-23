"use strict";

const { normalizeGmail } =
  require("./registrationOtpVerification");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function milliseconds(value) {
  if (value === null || value === undefined) {
    throw new Error("INVALID_DATABASE_TIMESTAMP");
  }

  const time = value instanceof Date
    ? value.getTime()
    : new Date(value).getTime();

  if (!Number.isSafeInteger(time) || time < 0) {
    throw new Error("INVALID_DATABASE_TIMESTAMP");
  }

  return time;
}

/*
 * INTERNAL TRANSACTION HELPER - NOT AN HTTP ENDPOINT.
 *
 * Caller requirements:
 *   BEGIN
 *   Acquire Gmail advisory lock and Gmail security
 *   row lock using lockGmailOtpSecurity().
 *   Require Gmail global state READY.
 *   Call this helper on the SAME pg client.
 *   Verify OTP code and update attempt counters.
 *   COMMIT or ROLLBACK.
 *
 * registrationIntentId must already be tied to
 * a server-issued, authenticated registration session.
 *
 * This helper does not commit, authorize an intent,
 * verify a code or update the database.
 *
 * It returns confidential OTP hash material ONLY
 * to the internal verification service.
 * Never serialize the returned row into an HTTP body.
 */
async function inspectV2OtpDelivery({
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
      !UUID.test(registrationIntentId || "") ||
      !UUID.test(challengeId || "")) {
    return { status: "INVALID_REQUEST" };
  }

  const result = await client.query(
    `SELECT
       otp.registration_intent_id,
       otp.email,
       otp.challenge_id,
       otp.request_id,
       otp.otp_salt,
       otp.otp_digest,
       otp.issued_at,
       otp.expires_at,
       otp.resend_after,
       otp.failed_attempts,
       otp.locked_until,
       otp.revoked_at,
       otp.verified_at,
       otp.consumed_at,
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
    [registrationIntentId, gmail, challengeId]
  );

  if (!result || !Array.isArray(result.rows)) {
    throw new Error("INVALID_OTP_QUERY_RESULT");
  }

  if (result.rows.length === 0) {
    return { status: "NOT_FOUND" };
  }

  if (result.rows.length !== 1) {
    throw new Error("DUPLICATE_OTP_CHALLENGE");
  }

  const row = result.rows[0];

  if (row.registration_intent_id !== registrationIntentId ||
      row.email !== gmail ||
      row.challenge_id !== challengeId) {
    throw new Error("OTP_SCOPE_MISMATCH");
  }

  // Delivery is server-authoritative.
  // An absent event must never be treated as SENT.
  if (row.delivery_status === null ||
      row.delivery_status === undefined) {
    return { status: "DELIVERY_NOT_CONFIRMED" };
  }

  if (row.delivery_status === "RESERVED") {
    return { status: "DELIVERY_PENDING" };
  }

  if (row.delivery_status === "FAILED") {
    return { status: "DELIVERY_FAILED" };
  }

  if (row.delivery_status !== "SENT") {
    throw new Error("INVALID_DELIVERY_STATE");
  }

  if (row.revoked_at != null) {
    return { status: "REVOKED" };
  }

  if (row.consumed_at != null) {
    return { status: "CONSUMED" };
  }

  if (row.verified_at != null) {
    return { status: "ALREADY_VERIFIED" };
  }

  const now = milliseconds(row.database_now);
  const expiresAt = milliseconds(row.expires_at);

  if (now >= expiresAt) {
    return { status: "EXPIRED" };
  }

  const attempts = Number(row.failed_attempts);

  if (!Number.isInteger(attempts) ||
      attempts < 0 || attempts > 5) {
    throw new Error("INVALID_OTP_ATTEMPT_COUNT");
  }

  if (attempts >= 5) {
    return { status: "CHALLENGE_EXHAUSTED" };
  }

  if (row.locked_until != null &&
      now < milliseconds(row.locked_until)) {
    return { status: "CHALLENGE_LOCKED" };
  }

  if (!/^[a-f0-9]{32}$/.test(row.otp_salt || "") ||
      !/^[a-f0-9]{64}$/.test(row.otp_digest || "")) {
    throw new Error("INVALID_OTP_HASH_STATE");
  }

  return {
    status: "READY",
    row,
    now
  };
}

module.exports = {
  inspectV2OtpDelivery
};