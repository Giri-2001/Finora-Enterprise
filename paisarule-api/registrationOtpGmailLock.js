"use strict";

const { normalizeGmail } =
  require("./registrationOtpVerification");

const { keyedIdentifier } =
  require("./registrationOtpUnifiedIssuance");

const MAX_FAILURES = 5;
const LOCK_SECONDS = 900;

function validTime(value) {
  const ms = new Date(value).getTime();

  if (!Number.isSafeInteger(ms) || ms < 0) {
    throw new Error("INVALID_DATABASE_TIME");
  }

  return ms;
}

function validAttempts(value) {
  const valueNumber = Number(value);

  if (!Number.isInteger(valueNumber) ||
      valueNumber < 0 ||
      valueNumber > MAX_FAILURES) {
    throw new Error("INVALID_FAILURE_COUNT");
  }

  return valueNumber;
}

/*
 * INTERNAL TRANSACTION HELPER.
 *
 * Caller owns BEGIN, COMMIT and ROLLBACK.
 * Use one checked-out PostgreSQL client.
 *
 * This helper MUST run before selecting an OTP row
 * FOR UPDATE. Shared lock order:
 *
 *   Gmail advisory lock
 *   Gmail security row lock
 *   OTP challenge row lock
 *
 * Never expose this state directly to HTTP clients.
 */
async function lockGmailOtpSecurity({
  client,
  email,
  rateSecret
}) {
  if (!client || typeof client.query !== "function") {
    throw new Error("INVALID_DB_CLIENT");
  }

  const gmail = normalizeGmail(email);

  if (!gmail) {
    return { status: "INVALID_GMAIL" };
  }

  const gmailKey = keyedIdentifier(
    rateSecret, "gmail", gmail
  );

  await client.query(
    "SELECT pg_advisory_xact_lock(927451, hashtext($1))",
    [gmail]
  );

  // Safe initialization when no security row exists.
  // Advisory lock serializes callers for the same Gmail.
  await client.query(
    `INSERT INTO paisarule_registration_otp_gmail_security
       (gmail_key, failed_attempts, updated_at)
     VALUES ($1, 0, NOW())
     ON CONFLICT (gmail_key) DO NOTHING`,
    [gmailKey]
  );

  const result = await client.query(
    `SELECT gmail_key, failed_attempts,
            locked_until, NOW() AS database_now
     FROM paisarule_registration_otp_gmail_security
     WHERE gmail_key = $1
     FOR UPDATE`,
    [gmailKey]
  );

  if (result.rows.length !== 1) {
    throw new Error("GMAIL_SECURITY_ROW_MISSING");
  }

  const row = result.rows[0];

  if (row.gmail_key !== gmailKey) {
    throw new Error("GMAIL_SECURITY_SCOPE_MISMATCH");
  }

  const failures = validAttempts(row.failed_attempts);
  const now = validTime(row.database_now);

  if (row.locked_until != null) {
    if (failures !== MAX_FAILURES) {
      throw new Error("INVALID_LOCK_STATE");
    }

    const lockedUntil = validTime(row.locked_until);

    if (now < lockedUntil) {
      return {
        status: "LOCKED",
        gmailKey,
        failures,
        retryAfterSeconds:
          Math.ceil((lockedUntil - now) / 1000)
      };
    }

    return {
      status: "NEW_CHALLENGE_REQUIRED",
      gmailKey,
      failures
    };
  }

  if (failures === MAX_FAILURES) {
    // Fail closed if a malformed row lacks lock time.
    throw new Error("MISSING_LOCK_TIMESTAMP");
  }

  return {
    status: "READY",
    gmailKey,
    failures
  };
}

/*
 * Record one incorrect OTP attempt.
 *
 * The caller MUST:
 * - hold the Gmail advisory and row locks;
 * - validate intent, challenge and delivery status;
 * - reject expired, consumed and already-used OTPs;
 * - use the SAME database transaction for both the
 *   Gmail-wide counter and challenge-local counter.
 *
 * Do not call this when OTP itself is invalid/expired
 * for reasons unrelated to an incorrect entered code.
 */
async function recordGmailOtpFailure({
  client,
  state
}) {
  if (!client || typeof client.query !== "function") {
    throw new Error("INVALID_DB_CLIENT");
  }

  if (!state || state.status !== "READY" ||
      !/^[a-f0-9]{64}$/.test(state.gmailKey || "")) {
    throw new Error("GMAIL_SECURITY_NOT_READY");
  }

  const oldCount = validAttempts(state.failures);

  if (oldCount >= MAX_FAILURES) {
    throw new Error("FAILURE_LIMIT_ALREADY_REACHED");
  }

  const nextCount = oldCount + 1;

  const result = await client.query(
    `UPDATE paisarule_registration_otp_gmail_security
     SET failed_attempts = $2,
         last_failure_at = NOW(),
         locked_until = CASE
           WHEN $2 = 5
           THEN NOW() + INTERVAL '15 minutes'
           ELSE NULL
         END,
         updated_at = NOW()
     WHERE gmail_key = $1
       AND failed_attempts = $3
       AND locked_until IS NULL
     RETURNING failed_attempts, locked_until`,
    [state.gmailKey, nextCount, oldCount]
  );

  if (result.rowCount !== 1 ||
      result.rows.length !== 1 ||
      validAttempts(result.rows[0].failed_attempts) !==
        nextCount) {
    throw new Error("GMAIL_SECURITY_UPDATE_CONFLICT");
  }

  if (nextCount === MAX_FAILURES &&
      result.rows[0].locked_until == null) {
    throw new Error("GMAIL_LOCK_NOT_PERSISTED");
  }

  return {
    status: nextCount === MAX_FAILURES
      ? "LOCKED"
      : "INCORRECT",
    failures: nextCount,
    remainingAttempts: MAX_FAILURES - nextCount,
    lockSeconds: nextCount === MAX_FAILURES
      ? LOCK_SECONDS
      : 0
  };
}

module.exports = {
  MAX_FAILURES,
  LOCK_SECONDS,
  lockGmailOtpSecurity,
  recordGmailOtpFailure
};