"use strict";

const { verifyOtp } = require("./registrationOtpCore");

const { normalizeGmail } =
  require("./registrationOtpVerification");

const {
  lockGmailOtpSecurity,
  recordGmailOtpFailure
} = require("./registrationOtpGmailLock");

const { inspectV2OtpDelivery } =
  require("./registrationOtpV2DeliveryGate");

const { authorizeRegistrationIntent } =
  require("./registrationIntentAuth");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function dbTime(value) {
  if (value === null || value === undefined) {
    throw new Error("INVALID_DATABASE_TIME");
  }

  const ms = new Date(value).getTime();

  if (!Number.isSafeInteger(ms) || ms < 0) {
    throw new Error("INVALID_DATABASE_TIME");
  }

  return ms;
}

/*
 * INTERNAL SERVICE ONLY.
 *
 * Caller must authenticate and authorize the
 * registration intent independently.
 *
 * The supplied UUID is not proof of ownership.
 *
 * Use ONE checked-out PostgreSQL client.
 * No connection pooling between statements.
 *
 * This module owns BEGIN/COMMIT/ROLLBACK.
 * Do not nest it inside another transaction.
 *
 * This implementation must NOT be exposed
 * publicly before V2 schema migration,
 * ownership enforcement and DB concurrency tests.
 */
async function verifyRegistrationOtpAtomicV2({
  client,
  registrationIntentId,
  email,
  challengeId,
  code,
  otpSecret,
  rateSecret,
  bearerToken,
  tokenSecret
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

  if (typeof otpSecret !== "string" ||
      otpSecret.length < 32) {
    throw new Error("OTP_SECRET_NOT_CONFIGURED");
  }

  if (typeof rateSecret !== "string" ||
      rateSecret.length < 32) {
    throw new Error("RATE_SECRET_NOT_CONFIGURED");
  }

  await client.query("BEGIN");

  let transactionOpen = true;

  async function rollbackResult(status, extras = {}) {
    await client.query("ROLLBACK");
    transactionOpen = false;
    return { status, ...extras };
  }

  try {
    // One shared lock order across issuance and verification.
    const security = await lockGmailOtpSecurity({
      client,
      email: gmail,
      rateSecret
    });

    if (security.status === "LOCKED") {
      return await rollbackResult("LOCKED", {
        retryAfterSeconds: security.retryAfterSeconds
      });
    }

    if (security.status === "NEW_CHALLENGE_REQUIRED") {
      return await rollbackResult("NEW_OTP_REQUIRED");
    }

    if (security.status !== "READY") {
      throw new Error("GMAIL_SECURITY_INVALID_STATE");
    }

    // Authenticate the registration intent AFTER
    // Gmail locks and BEFORE reading the OTP row.
    // All operations use the SAME transaction.
    const intentAuth = await authorizeRegistrationIntent({
      client,
      registrationIntentId,
      email: gmail,
      bearerToken,
      tokenSecret
    });

    if (intentAuth.status !== "AUTHORIZED") {
      return await rollbackResult(
        intentAuth.status === "INVALID_REQUEST"
          ? "UNAUTHORIZED"
          : intentAuth.status
      );
    }

    const gate = await inspectV2OtpDelivery({
      client,
      registrationIntentId,
      email: gmail,
      challengeId
    });

    if (gate.status !== "READY") {
      return await rollbackResult(gate.status);
    }

    const row = gate.row;

    const previousAttempts = Number(row.failed_attempts);

    if (!Number.isInteger(previousAttempts) ||
        previousAttempts < 0 ||
        previousAttempts >= 5) {
      throw new Error("INVALID_CHALLENGE_ATTEMPTS");
    }

    const record = {
      email: row.email,
      salt: row.otp_salt,
      codeDigest: row.otp_digest,
      issuedAt: dbTime(row.issued_at),
      expiresAt: dbTime(row.expires_at),
      resendAfter: dbTime(row.resend_after),
      attempts: previousAttempts,
      consumed: false
    };

    const outcome = verifyOtp({
      record,
      code,
      secret: otpSecret,
      now: gate.now
    });

    if (outcome.status === "VERIFIED") {
      // Verified does not mean consumed.
      // Final registration consumption is a
      // separate atomic business operation.
      const verified = await client.query(
        `UPDATE paisarule_registration_otp
         SET verified_at = NOW(),
             updated_at = NOW()
         WHERE registration_intent_id = $1
           AND email = $2
           AND challenge_id = $3
           AND request_id = $4
           AND revoked_at IS NULL
           AND verified_at IS NULL
           AND consumed_at IS NULL
           AND expires_at > clock_timestamp()
         RETURNING challenge_id`,
        [
          registrationIntentId,
          gmail,
          challengeId,
          row.request_id
        ]
      );

      if (verified.rowCount !== 1 ||
          !Array.isArray(verified.rows) ||
          verified.rows.length !== 1 ||
          verified.rows[0].challenge_id !== challengeId) {
        throw new Error("OTP_VERIFY_UPDATE_CONFLICT");
      }

      // A successfully verified Gmail clears
      // its accumulated wrong-attempt counter.
      const reset = await client.query(
        `UPDATE paisarule_registration_otp_gmail_security
         SET failed_attempts = 0,
             locked_until = NULL,
             last_success_at = NOW(),
             updated_at = NOW()
         WHERE gmail_key = $1
           AND failed_attempts = $2
           AND locked_until IS NULL
         RETURNING gmail_key`,
        [security.gmailKey, security.failures]
      );

      if (reset.rowCount !== 1 ||
          !Array.isArray(reset.rows) ||
          reset.rows.length !== 1 ||
          reset.rows[0].gmail_key !== security.gmailKey) {
        throw new Error("GMAIL_SUCCESS_RESET_CONFLICT");
      }

      await client.query("COMMIT");
      transactionOpen = false;

      return { status: "VERIFIED" };
    }

    if (outcome.status === "INCORRECT" ||
        outcome.status === "LOCKED") {
      const nextAttempts = outcome.record.attempts;

      if (nextAttempts !== previousAttempts + 1) {
        throw new Error("INVALID_OTP_FAILURE_INCREMENT");
      }

      const globalFailure = await recordGmailOtpFailure({
        client,
        state: security
      });

      // Challenge and Gmail counters must commit together.
      const updated = await client.query(
        `UPDATE paisarule_registration_otp
         SET failed_attempts = $5,
             locked_until = CASE
               WHEN $5 = 5
               THEN NOW() + INTERVAL '15 minutes'
               ELSE locked_until
             END,
             updated_at = NOW()
         WHERE registration_intent_id = $1
           AND email = $2
           AND challenge_id = $3
           AND request_id = $4
           AND failed_attempts = $6
           AND revoked_at IS NULL
           AND verified_at IS NULL
           AND consumed_at IS NULL
           AND expires_at > clock_timestamp()
         RETURNING failed_attempts`,
        [
          registrationIntentId,
          gmail,
          challengeId,
          row.request_id,
          nextAttempts,
          previousAttempts
        ]
      );

      if (updated.rowCount !== 1 ||
          !Array.isArray(updated.rows) ||
          updated.rows.length !== 1 ||
          Number(updated.rows[0].failed_attempts) !==
            nextAttempts) {
        throw new Error("OTP_FAILURE_UPDATE_CONFLICT");
      }

      await client.query("COMMIT");
      transactionOpen = false;

      return {
        status: globalFailure.status === "LOCKED" ||
          outcome.status === "LOCKED"
          ? "LOCKED"
          : "INCORRECT",
        remainingAttempts: Math.min(
          5 - nextAttempts,
          globalFailure.remainingAttempts
        )
      };
    }

    return await rollbackResult(outcome.status);
  } catch (error) {
    if (transactionOpen) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Preserve the original error.
      }
    }

    throw error;
  }
}

module.exports = {
  verifyRegistrationOtpAtomicV2
};