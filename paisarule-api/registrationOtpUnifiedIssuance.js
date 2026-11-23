"use strict";

const { randomUUID, createHmac } = require("node:crypto");
const { createOtp } = require("./registrationOtpCore");
const { normalizeGmail } = require("./registrationOtpVerification");
const {
  reserveOtpRateLimit
} = require("./registrationOtpRateLimitReservation");

function keyedIdentifier(secret, kind, value) {
  if (typeof secret !== "string" || secret.length < 32) {
    throw new Error("RATE_SECRET_NOT_CONFIGURED");
  }

  return createHmac("sha256", secret)
    .update(JSON.stringify(["PAISARULE_RATE_V1", kind, value]))
    .digest("hex");
}

function dbTimestamp(value) {
  const time = new Date(value).getTime();

  if (!Number.isSafeInteger(time) || time < 0) {
    throw new Error("INVALID_DATABASE_TIME");
  }

  return time;
}

/*
 * Server-only operation.
 *
 * Client must be ONE checked-out PostgreSQL connection.
 * client.query must belong to that connection throughout.
 *
 * trustedIp MUST be validated by the HTTP ingress layer.
 * Never pass an untrusted X-Forwarded-For header directly.
 *
 * otpCode is returned only to a future internal delivery
 * service. Never expose this return value over HTTP.
 *
 * No mail is sent inside this transaction.
 */
async function issueUnifiedRegistrationOtp({
  client,
  email,
  trustedIp,
  otpSecret,
  rateSecret
}) {
  if (!client || typeof client.query !== "function") {
    throw new Error("INVALID_DB_CLIENT");
  }

  const gmail = normalizeGmail(email);

  if (!gmail) {
    return { status: "INVALID_GMAIL" };
  }

  if (typeof trustedIp !== "string" ||
      trustedIp.length < 3 ||
      trustedIp.length > 45 ||
      /[\s,]/.test(trustedIp)) {
    return { status: "INVALID_TRUSTED_IP" };
  }

  if (typeof otpSecret !== "string" ||
      otpSecret.length < 32) {
    throw new Error("OTP_SECRET_NOT_CONFIGURED");
  }

  const gmailKey = keyedIdentifier(
    rateSecret, "gmail", gmail
  );

  const ipKey = keyedIdentifier(
    rateSecret, "ip", trustedIp
  );

  await client.query("BEGIN");

  try {
    // Shared issuance lock is always first.
    await client.query(
      "SELECT pg_advisory_xact_lock(927451, hashtext($1))",
      [gmail]
    );

    const current = await client.query(
      `SELECT challenge_id, resend_after,
              failed_attempts, locked_until,
              verified_at, consumed_at,
              NOW() AS database_now
       FROM paisarule_registration_otp
       WHERE email = $1
       FOR UPDATE`,
      [gmail]
    );

    if (current.rows.length > 1) {
      throw new Error("DUPLICATE_OTP_ROWS");
    }

    let now;

    if (current.rows.length === 1) {
      const row = current.rows[0];
      now = dbTimestamp(row.database_now);

      if (row.verified_at || row.consumed_at) {
        await client.query("COMMIT");
        return { status: "ALREADY_VERIFIED" };
      }

      const attempts = Number(row.failed_attempts);

      if (!Number.isInteger(attempts) ||
          attempts < 0 || attempts > 5) {
        throw new Error("INVALID_ATTEMPT_COUNT");
      }

      if (attempts === 5) {
        if (!row.locked_until) {
          throw new Error("MISSING_LOCK_TIMESTAMP");
        }

        const lockedUntil = dbTimestamp(row.locked_until);

        if (now < lockedUntil) {
          await client.query("COMMIT");
          return {
            status: "LOCKED",
            retryAfterSeconds:
              Math.ceil((lockedUntil - now) / 1000)
          };
        }
      } else {
        const resendAfter = dbTimestamp(row.resend_after);

        if (now < resendAfter) {
          await client.query("COMMIT");
          return {
            status: "COOLDOWN",
            retryAfterSeconds:
              Math.ceil((resendAfter - now) / 1000)
          };
        }
      }
    } else {
      const clock = await client.query(
        "SELECT NOW() AS database_now"
      );

      if (clock.rows.length !== 1) {
        throw new Error("DATABASE_CLOCK_UNAVAILABLE");
      }

      now = dbTimestamp(clock.rows[0].database_now);
    }

    const challengeId = randomUUID();
    const requestId = randomUUID();

    // Rate-limit helper NEVER starts or commits a transaction.
    const reserved = await reserveOtpRateLimit({
      client,
      gmailKey,
      ipKey,
      requestId,
      challengeId
    });

    if (reserved.status !== "RESERVED") {
      await client.query("ROLLBACK");
      return { status: reserved.status };
    }

    const generated = createOtp({
      email: gmail,
      secret: otpSecret,
      now
    });

    const saved = await client.query(
      `INSERT INTO paisarule_registration_otp (
         email, challenge_id, otp_salt, otp_digest,
         issued_at, expires_at, resend_after,
         failed_attempts, locked_until,
         verified_at, consumed_at, updated_at
       )
       VALUES (
         $1, $2, $3, $4,
         NOW(), NOW() + INTERVAL '10 minutes',
         NOW() + INTERVAL '60 seconds',
         0, NULL, NULL, NULL, NOW()
       )
       ON CONFLICT (email) DO UPDATE SET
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
        gmail,
        challengeId,
        generated.record.salt,
        generated.record.codeDigest
      ]
    );

    if (saved.rowCount !== 1 ||
        saved.rows[0]?.challenge_id !== challengeId) {
      throw new Error("OTP_CHALLENGE_WRITE_CONFLICT");
    }

    await client.query("COMMIT");

    return {
      status: "ISSUED",
      requestId,
      challengeId,
      expiresInSeconds: 600,
      resendAfterSeconds: 60,

      // Confidential, server-internal delivery value.
      otpCode: generated.code
    };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Preserve the original failure.
    }

    throw error;
  }
}

module.exports = {
  issueUnifiedRegistrationOtp,
  keyedIdentifier
};