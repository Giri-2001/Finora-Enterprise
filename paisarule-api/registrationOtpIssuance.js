"use strict";

const { randomUUID } = require("node:crypto");
const {
  createOtp,
  OTP_RESEND_COOLDOWN_MS,
  OTP_MAX_ATTEMPTS
} = require("./registrationOtpCore");

const { normalizeGmail } =
  require("./registrationOtpVerification");

/*
 * INTERNAL SERVER-SIDE FUNCTION ONLY.
 * Never return otpCode to an HTTP client or write it to logs.
 * Delivery and persistent rate limits require separate integration.
 */
async function issueRegistrationOtp({
  client,
  email,
  secret
}) {
  if (!client || typeof client.query !== "function") {
    throw new Error("INVALID_DB_CLIENT");
  }

  const normalizedEmail = normalizeGmail(email);

  if (!normalizedEmail) {
    return { status: "INVALID_GMAIL" };
  }

  if (typeof secret !== "string" || secret.length < 32) {
    throw new Error("OTP_SECRET_NOT_CONFIGURED");
  }

  await client.query("BEGIN");

  try {
    // Prevent two first-time requests for the same Gmail racing.
    // Both-argument advisory lock uses PostgreSQL int4,int4.
    await client.query(
      "SELECT pg_advisory_xact_lock(927451, hashtext($1))",
      [normalizedEmail]
    );

    const current = await client.query(
      `SELECT
         challenge_id,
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

    let now;

    if (current.rows.length === 1) {
      const row = current.rows[0];
      now = new Date(row.database_now).getTime();

      if (!Number.isSafeInteger(now) || now < 0) {
        throw new Error("INVALID_DATABASE_TIME");
      }

      if (row.verified_at || row.consumed_at) {
        await client.query("COMMIT");
        return { status: "ALREADY_VERIFIED" };
      }

      const attempts = Number(row.failed_attempts);

      if (!Number.isInteger(attempts) ||
          attempts < 0 ||
          attempts > OTP_MAX_ATTEMPTS) {
        throw new Error("INVALID_ATTEMPT_COUNT");
      }

      if (attempts >= OTP_MAX_ATTEMPTS) {
        if (!row.locked_until) {
          throw new Error("MISSING_LOCK_TIMESTAMP");
        }

        const lockedUntil =
          new Date(row.locked_until).getTime();

        if (!Number.isSafeInteger(lockedUntil)) {
          throw new Error("INVALID_LOCK_TIMESTAMP");
        }

        if (now < lockedUntil) {
          await client.query("COMMIT");

          return {
            status: "LOCKED",
            retryAfterSeconds:
              Math.ceil((lockedUntil - now) / 1000)
          };
        }

        // Expired lock: old OTP remains invalid.
        // Fresh issuance below resets the attempt counter.
      } else {
        const resendAfter =
          new Date(row.resend_after).getTime();

        if (!Number.isSafeInteger(resendAfter)) {
          throw new Error("INVALID_RESEND_TIMESTAMP");
        }

        if (now < resendAfter) {
          await client.query("COMMIT");

          return {
            status: "COOLDOWN",
            retryAfterSeconds:
              Math.ceil((resendAfter - now) / 1000)
          };
        }
      }
    } else if (current.rows.length === 0) {
      const clock = await client.query(
        "SELECT NOW() AS database_now"
      );

      if (clock.rows.length !== 1) {
        throw new Error("DATABASE_CLOCK_UNAVAILABLE");
      }

      now = new Date(
        clock.rows[0].database_now
      ).getTime();

      if (!Number.isSafeInteger(now) || now < 0) {
        throw new Error("INVALID_DATABASE_TIME");
      }
    } else {
      throw new Error("DUPLICATE_OTP_ROWS");
    }

    const challengeId = randomUUID();

    const generated = createOtp({
      email: normalizedEmail,
      secret,
      now
    });

    // SQL is executed inside the same transaction and advisory
    // lock. PostgreSQL NOW() supplies authoritative UTC time.
    const saved = await client.query(
      `INSERT INTO paisarule_registration_otp (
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
         updated_at
       )
       VALUES (
         $1, $2, $3, $4,
         NOW(),
         NOW() + INTERVAL '10 minutes',
         NOW() + INTERVAL '60 seconds',
         0, NULL, NULL, NULL, NOW()
       )
       ON CONFLICT (email)
       DO UPDATE SET
         challenge_id = EXCLUDED.challenge_id,
         otp_salt = EXCLUDED.otp_salt,
         otp_digest = EXCLUDED.otp_digest,
         issued_at = EXCLUDED.issued_at,
         expires_at = EXCLUDED.expires_at,
         resend_after = EXCLUDED.resend_after,
         failed_attempts = 0,
         locked_until = NULL,
         verified_at = NULL,
         consumed_at = NULL,
         updated_at = NOW()
       WHERE paisarule_registration_otp.verified_at IS NULL
         AND paisarule_registration_otp.consumed_at IS NULL
       RETURNING challenge_id`,
      [
        normalizedEmail,
        challengeId,
        generated.record.salt,
        generated.record.codeDigest
      ]
    );

    if (saved.rowCount !== 1 ||
        saved.rows[0]?.challenge_id !== challengeId) {
      throw new Error("OTP_ISSUANCE_CONFLICT");
    }

    await client.query("COMMIT");

    return {
      status: "ISSUED",
      email: normalizedEmail,
      challengeId,
      expiresInSeconds: 600,
      resendAfterSeconds:
        OTP_RESEND_COOLDOWN_MS / 1000,

      // INTERNAL DELIVERY ONLY; never send to browser/API.
      otpCode: generated.code
    };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Keep original failure.
    }

    throw error;
  }
}

module.exports = {
  issueRegistrationOtp
};