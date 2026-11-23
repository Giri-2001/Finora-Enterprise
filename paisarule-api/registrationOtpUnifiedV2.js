"use strict";

const { randomUUID } = require("node:crypto");
const { createOtp } = require("./registrationOtpCore");
const { normalizeGmail } = require("./registrationOtpVerification");
const { keyedIdentifier } = require("./registrationOtpUnifiedIssuance");
const { lockGmailOtpSecurity } = require("./registrationOtpGmailLock");
const { authorizeRegistrationIntent } = require("./registrationIntentAuth");
const { recoverExpiredGmailLock } = require("./registrationOtpLockRecovery");
const { reserveOtpRateLimit } =
  require("./registrationOtpRateLimitReservation");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validTime(value) {
  const time = new Date(value).getTime();
  if (!Number.isSafeInteger(time) || time < 0) {
    throw new Error("INVALID_DATABASE_TIME");
  }
  return time;
}

async function issueRegistrationOtpV2({
  client,
  registrationIntentId,
  email,
  trustedIp,
  otpSecret,
  rateSecret,
  bearerToken,
  tokenSecret
}) {
  if (!client || typeof client.query !== "function") {
    throw new Error("INVALID_DB_CLIENT");
  }

  const gmail = normalizeGmail(email);

  if (!gmail || !UUID.test(registrationIntentId || "")) {
    return { status: "INVALID_REQUEST" };
  }

  if (typeof trustedIp !== "string" ||
      trustedIp.length < 3 ||
      trustedIp.length > 45 ||
      /[\s,]/.test(trustedIp)) {
    return { status: "INVALID_TRUSTED_IP" };
  }

  if (typeof otpSecret !== "string" || otpSecret.length < 32) {
    throw new Error("OTP_SECRET_NOT_CONFIGURED");
  }

  const gmailKey = keyedIdentifier(rateSecret, "gmail", gmail);
  const ipKey = keyedIdentifier(rateSecret, "ip", trustedIp);

  await client.query("BEGIN");

  try {
    // Lock order:
    // Gmail advisory -> Gmail security row ->
    // intent OTP row -> rate reservation locks.
    const security = await lockGmailOtpSecurity({
      client, email: gmail, rateSecret
    });

    // Authorization is checked BEFORE any OTP operation,
    // including expired Gmail lock recovery.
    // Same transaction, after Gmail advisory/row locks.
    const intentAuth = await authorizeRegistrationIntent({
      client,
      registrationIntentId,
      email: gmail,
      bearerToken,
      tokenSecret
    });

    if (intentAuth.status !== "AUTHORIZED") {
      await client.query("ROLLBACK");

      return {
        status: intentAuth.status === "INVALID_REQUEST"
          ? "UNAUTHORIZED"
          : intentAuth.status
      };
    }

    if (security.gmailKey !== gmailKey) {
      throw new Error("GMAIL_SECURITY_KEY_MISMATCH");
    }

    if (security.status === "LOCKED") {
      await client.query("ROLLBACK");
      return {
        status: "LOCKED",
        retryAfterSeconds: security.retryAfterSeconds
      };
    }

    let recovered = false;

    if (security.status === "NEW_CHALLENGE_REQUIRED") {
      const recovery = await recoverExpiredGmailLock({
        client,
        email: gmail,
        rateSecret,
        securityState: security
      });

      if (recovery.status !== "RECOVERY_PREPARED" ||
          recovery.freshChallengeRequired !== true) {
        throw new Error("RECOVERY_PREPARATION_FAILED");
      }

      recovered = true;
    } else if (security.status !== "READY") {
      throw new Error("GMAIL_SECURITY_INVALID_STATE");
    }

    const selected = await client.query(
      `SELECT registration_intent_id, email,
              challenge_id, resend_after,
              failed_attempts, locked_until,
              verified_at, consumed_at, revoked_at,
              NOW() AS database_now
       FROM paisarule_registration_otp
       WHERE registration_intent_id = $1
       FOR UPDATE`,
      [registrationIntentId]
    );

    if (selected.rows.length > 1) {
      throw new Error("DUPLICATE_INTENT_ROWS");
    }

    let now;

    if (selected.rows.length === 1) {
      const row = selected.rows[0];

      if (row.email !== gmail) {
        await client.query("ROLLBACK");
        return { status: "INTENT_EMAIL_MISMATCH" };
      }

      if (row.verified_at || row.consumed_at) {
        await client.query("ROLLBACK");
        return { status: "ALREADY_VERIFIED" };
      }

      now = validTime(row.database_now);
      const attempts = Number(row.failed_attempts);

      if (!Number.isInteger(attempts) ||
          attempts < 0 || attempts > 5) {
        throw new Error("INVALID_ATTEMPT_COUNT");
      }

      if (row.revoked_at && !recovered) {
        await client.query("ROLLBACK");
        return { status: "CHALLENGE_REVOKED" };
      }

      if (attempts === 5 && !recovered) {
        await client.query("ROLLBACK");
        return { status: "CHALLENGE_EXHAUSTED" };
      }

      if (!recovered && row.locked_until &&
          now < validTime(row.locked_until)) {
        await client.query("ROLLBACK");
        return { status: "CHALLENGE_LOCKED" };
      }

      if (!recovered && now < validTime(row.resend_after)) {
        await client.query("ROLLBACK");
        return { status: "COOLDOWN" };
      }
    } else {
      const clock = await client.query(
        "SELECT NOW() AS database_now"
      );

      if (clock.rows.length !== 1) {
        throw new Error("DATABASE_CLOCK_UNAVAILABLE");
      }

      now = validTime(clock.rows[0].database_now);
    }

    const requestId = randomUUID();
    const challengeId = randomUUID();

    const reservation = await reserveOtpRateLimit({
      client, gmailKey, ipKey, requestId, challengeId
    });

    if (reservation.status !== "RESERVED") {
      await client.query("ROLLBACK");
      return { status: reservation.status };
    }

    const generated = createOtp({
      email: gmail, secret: otpSecret, now
    });

    const saved = await client.query(
      `INSERT INTO paisarule_registration_otp (
         registration_intent_id, email,
         challenge_id, request_id,
         otp_salt, otp_digest,
         issued_at, expires_at, resend_after,
         failed_attempts, locked_until,
         verified_at, consumed_at, updated_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6,
         NOW(), NOW() + INTERVAL '10 minutes',
         NOW() + INTERVAL '60 seconds',
         0, NULL, NULL, NULL, NOW()
       )
       ON CONFLICT (registration_intent_id)
       DO UPDATE SET
         challenge_id = EXCLUDED.challenge_id,
         request_id = EXCLUDED.request_id,
         otp_salt = EXCLUDED.otp_salt,
         otp_digest = EXCLUDED.otp_digest,
         issued_at = EXCLUDED.issued_at,
         expires_at = EXCLUDED.expires_at,
         resend_after = EXCLUDED.resend_after,
         failed_attempts = 0,
         locked_until = NULL,
         verified_at = NULL,
         consumed_at = NULL,
         revoked_at = NULL,
         updated_at = NOW()
       WHERE paisarule_registration_otp.email = EXCLUDED.email
         AND paisarule_registration_otp.verified_at IS NULL
         AND paisarule_registration_otp.consumed_at IS NULL
       RETURNING challenge_id, request_id`,
      [
        registrationIntentId,
        gmail,
        challengeId,
        requestId,
        generated.record.salt,
        generated.record.codeDigest
      ]
    );

    if (saved.rowCount !== 1 ||
        saved.rows[0]?.challenge_id !== challengeId ||
        saved.rows[0]?.request_id !== requestId) {
      throw new Error("OTP_V2_WRITE_CONFLICT");
    }

    await client.query("COMMIT");

    return {
      status: "ISSUED",
      requestId,
      challengeId,
      registrationIntentId,
      expiresInSeconds: 600,
      resendAfterSeconds: 60,
      otpCode: generated.code
    };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Preserve original failure.
    }
    throw error;
  }
}

module.exports = { issueRegistrationOtpV2 };