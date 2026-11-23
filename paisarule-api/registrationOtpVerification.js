"use strict";

const { verifyOtp, OTP_MAX_ATTEMPTS } =
  require("./registrationOtpCore");

const LOCK_DURATION_MINUTES = 15;

function normalizeGmail(value) {
  if (typeof value !== "string") {
    return null;
  }

  const email = value.trim().toLowerCase();

  return /^[a-z0-9._%+-]+@gmail\.com$/.test(email)
    ? email
    : null;
}

function databaseTime(value) {
  const timestamp = value instanceof Date
    ? value.getTime()
    : new Date(value).getTime();

  if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
    throw new Error("INVALID_DATABASE_TIME");
  }

  return timestamp;
}

async function verifyRegistrationOtp({
  client,
  email,
  challengeId,
  code,
  secret
}) {
  if (!client || typeof client.query !== "function") {
    throw new Error("INVALID_DB_CLIENT");
  }

  const normalizedEmail = normalizeGmail(email);

  if (!normalizedEmail ||
      typeof challengeId !== "string" ||
      !/^[a-f0-9-]{36}$/i.test(challengeId)) {
    return { status: "INVALID_REQUEST" };
  }

  if (typeof secret !== "string" || secret.length < 32) {
    throw new Error("OTP_SECRET_NOT_CONFIGURED");
  }

  await client.query("BEGIN");

  try {
    const selected = await client.query(
      `SELECT
         email,
         challenge_id,
         otp_salt,
         otp_digest,
         issued_at,
         expires_at,
         resend_after,
         failed_attempts,
         locked_until,
         verified_at,
         consumed_at,
         NOW() AS database_now
       FROM paisarule_registration_otp
       WHERE email = $1
       FOR UPDATE`,
      [normalizedEmail]
    );

    if (selected.rows.length !== 1) {
      await client.query("COMMIT");
      return { status: "NOT_FOUND" };
    }

    const row = selected.rows[0];
    const now = databaseTime(row.database_now);

    if (row.challenge_id !== challengeId) {
      await client.query("COMMIT");
      return { status: "INVALID_CHALLENGE" };
    }

    if (row.verified_at || row.consumed_at) {
      await client.query("COMMIT");
      return { status: "ALREADY_USED" };
    }

    if (row.locked_until &&
        now < databaseTime(row.locked_until)) {
      await client.query("COMMIT");
      return {
        status: "LOCKED",
        retryAfterSeconds: Math.ceil(
          (databaseTime(row.locked_until) - now) / 1000
        )
      };
    }

    // Expired lock never reactivates the old OTP.
    // The Owner must request a completely new challenge.
    if (Number(row.failed_attempts) >= OTP_MAX_ATTEMPTS) {
      await client.query("COMMIT");
      return { status: "NEW_OTP_REQUIRED" };
    }

    const record = {
      email: row.email,
      salt: row.otp_salt,
      codeDigest: row.otp_digest,
      issuedAt: databaseTime(row.issued_at),
      expiresAt: databaseTime(row.expires_at),
      resendAfter: databaseTime(row.resend_after),
      attempts: Number(row.failed_attempts),
      consumed: false
    };

    const outcome = verifyOtp({
      record,
      code,
      secret,
      now
    });

    if (outcome.status === "VERIFIED") {
      const updated = await client.query(
        `UPDATE paisarule_registration_otp
         SET verified_at = NOW(),
             updated_at = NOW()
         WHERE email = $1
           AND challenge_id = $2
           AND verified_at IS NULL
           AND consumed_at IS NULL
         RETURNING challenge_id`,
        [normalizedEmail, challengeId]
      );

      if (updated.rowCount !== 1) {
        throw new Error("OTP_UPDATE_CONFLICT");
      }

      await client.query("COMMIT");
      return { status: "VERIFIED" };
    }

    if (outcome.status === "INCORRECT" ||
        outcome.status === "LOCKED") {
      const attempts = outcome.record.attempts;

      const updated = await client.query(
        `UPDATE paisarule_registration_otp
         SET failed_attempts = $2,
             locked_until = CASE
               WHEN $2 = 5
               THEN NOW() + INTERVAL '15 minutes'
               ELSE locked_until
             END,
             updated_at = NOW()
         WHERE email = $1
           AND challenge_id = $3
           AND failed_attempts = $4
           AND verified_at IS NULL
           AND consumed_at IS NULL
         RETURNING failed_attempts`,
        [
          normalizedEmail,
          attempts,
          challengeId,
          record.attempts
        ]
      );

      if (updated.rowCount !== 1) {
        throw new Error("OTP_UPDATE_CONFLICT");
      }

      await client.query("COMMIT");

      return {
        status: outcome.status,
        remainingAttempts: OTP_MAX_ATTEMPTS - attempts
      };
    }

    await client.query("COMMIT");
    return { status: outcome.status };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Preserve the original transaction failure.
    }
    throw error;
  }
}

module.exports = {
  LOCK_DURATION_MINUTES,
  normalizeGmail,
  verifyRegistrationOtp
};