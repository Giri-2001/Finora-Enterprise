"use strict";

const { LIMITS } =
  require("./registrationOtpDeliveryPolicy");

/*
 * INTERNAL TRANSACTION HELPER ONLY.
 *
 * Caller must own BEGIN / COMMIT / ROLLBACK.
 * Must use the same checked-out pg client.
 *
 * Caller must obtain its OTP issuance lock BEFORE
 * calling this helper, then follow this helper's
 * Gmail-lock -> IP-lock order consistently.
 *
 * This helper accepts precomputed HMAC-SHA256 keys.
 * HMAC key derivation and trusted IP resolution
 * are deliberately NOT implemented here.
 */

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const HASH = /^[a-f0-9]{64}$/;

function validCount(value) {
  const number = Number(value);

  if (!Number.isSafeInteger(number) || number < 0) {
    throw new Error("INVALID_RATE_LIMIT_COUNT");
  }

  return number;
}

async function reserveOtpRateLimit({
  client,
  gmailKey,
  ipKey,
  requestId,
  challengeId
}) {
  if (!client || typeof client.query !== "function") {
    throw new Error("INVALID_DB_CLIENT");
  }

  if (!HASH.test(gmailKey || "") ||
      !HASH.test(ipKey || "") ||
      !UUID.test(requestId || "") ||
      !UUID.test(challengeId || "")) {
    return { status: "INVALID_REQUEST" };
  }

  // This helper MUST be called inside an existing
  // transaction. Locks alone do not start one.
  //
  // Namespace separation avoids Gmail/IP collisions.
  await client.query(
    "SELECT pg_advisory_xact_lock(927452, hashtext($1))",
    [gmailKey]
  );

  await client.query(
    "SELECT pg_advisory_xact_lock(927453, hashtext($1))",
    [ipKey]
  );

  // Database NOW() defines all rolling windows.
  // Count committed reservations, including deliveries
  // that subsequently failed.
  const result = await client.query(
    `SELECT
       COUNT(*) FILTER (
         WHERE gmail_key = $1
           AND requested_at > NOW() - INTERVAL '1 hour'
       ) AS gmail_hour,
       COUNT(*) FILTER (
         WHERE gmail_key = $1
           AND requested_at > NOW() - INTERVAL '24 hours'
       ) AS gmail_day,
       COUNT(*) FILTER (
         WHERE ip_key = $2
           AND requested_at > NOW() - INTERVAL '1 hour'
       ) AS ip_hour
     FROM paisarule_otp_request_events
     WHERE (
       gmail_key = $1
       AND requested_at > NOW() - INTERVAL '24 hours'
     ) OR (
       ip_key = $2
       AND requested_at > NOW() - INTERVAL '1 hour'
     )`,
    [gmailKey, ipKey]
  );

  if (result.rows.length !== 1) {
    throw new Error("RATE_LIMIT_QUERY_INVALID");
  }

  const row = result.rows[0];

  const gmailHour = validCount(row.gmail_hour);
  const gmailDay = validCount(row.gmail_day);
  const ipHour = validCount(row.ip_hour);

  if (gmailHour >= LIMITS.gmailHour) {
    return { status: "GMAIL_HOURLY_LIMIT" };
  }

  if (gmailDay >= LIMITS.gmailDay) {
    return { status: "GMAIL_DAILY_LIMIT" };
  }

  if (ipHour >= LIMITS.ipHour) {
    return { status: "IP_HOURLY_LIMIT" };
  }

  const saved = await client.query(
    `INSERT INTO paisarule_otp_request_events (
       request_id,
       challenge_id,
       gmail_key,
       ip_key,
       requested_at,
       delivery_status
     )
     VALUES ($1, $2, $3, $4, NOW(), 'RESERVED')
     RETURNING request_id`,
    [requestId, challengeId, gmailKey, ipKey]
  );

  if (saved.rowCount !== 1 ||
      saved.rows[0]?.request_id !== requestId) {
    throw new Error("RESERVATION_WRITE_CONFLICT");
  }

  return {
    status: "RESERVED",
    requestId,
    challengeId
  };
}

module.exports = {
  reserveOtpRateLimit
};