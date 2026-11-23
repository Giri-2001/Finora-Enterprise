"use strict";

const { normalizeGmail } =
  require("./registrationOtpVerification");

const { keyedIdentifier } =
  require("./registrationOtpUnifiedIssuance");

/*
 * INTERNAL TRANSACTION HELPER ONLY.
 *
 * Required caller sequence:
 *
 * BEGIN
 * lockGmailOtpSecurity()  // advisory + security row
 * recoverExpiredGmailLock()
 * reserveOtpRateLimit()
 * insert new OTP challenge
 * COMMIT
 *
 * The caller MUST roll back if ANY later action fails.
 *
 * Do not call this helper outside the locked transaction.
 * Never expose it directly through HTTP.
 *
 * A caller-supplied state object is NOT authorization.
 * Caller must obtain state using lockGmailOtpSecurity
 * on the SAME checked-out PostgreSQL connection.
 */
async function recoverExpiredGmailLock({
  client,
  email,
  rateSecret,
  securityState
}) {
  if (!client || typeof client.query !== "function") {
    throw new Error("INVALID_DB_CLIENT");
  }

  const gmail = normalizeGmail(email);

  if (!gmail) {
    return { status: "INVALID_GMAIL" };
  }

  const gmailKey = keyedIdentifier(
    rateSecret,
    "gmail",
    gmail
  );

  if (!securityState ||
      securityState.status !== "NEW_CHALLENGE_REQUIRED" ||
      securityState.gmailKey !== gmailKey ||
      securityState.failures !== 5) {
    throw new Error("RECOVERY_PRECONDITION_FAILED");
  }

  /*
   * First invalidate ALL unverified pending challenges
   * for this Gmail, including other registration intents.
   *
   * Current production readiness: HOLD.
   * V2 verification must reject revoked_at != NULL.
   */
  const revoked = await client.query(
    `UPDATE paisarule_registration_otp
     SET revoked_at = NOW(),
         updated_at = NOW()
     WHERE email = $1
       AND revoked_at IS NULL
       AND verified_at IS NULL
       AND consumed_at IS NULL
     RETURNING registration_intent_id`,
    [gmail]
  );

  if (!revoked ||
      !Number.isSafeInteger(revoked.rowCount) ||
      revoked.rowCount < 0 ||
      !Array.isArray(revoked.rows) ||
      revoked.rows.length !== revoked.rowCount) {
    throw new Error("OTP_REVOCATION_RESULT_INVALID");
  }

  /*
   * Reset only an EXPIRED Gmail-wide lock.
   * PostgreSQL NOW() controls the boundary.
   * A concurrent lock-state change must fail closed.
   */
  const reset = await client.query(
    `UPDATE paisarule_registration_otp_gmail_security
     SET failed_attempts = 0,
         locked_until = NULL,
         updated_at = NOW()
     WHERE gmail_key = $1
       AND failed_attempts = 5
       AND locked_until IS NOT NULL
       AND locked_until <= NOW()
     RETURNING gmail_key`,
    [gmailKey]
  );

  if (!reset ||
      reset.rowCount !== 1 ||
      !Array.isArray(reset.rows) ||
      reset.rows.length !== 1 ||
      reset.rows[0].gmail_key !== gmailKey) {
    throw new Error("GMAIL_RECOVERY_RESET_CONFLICT");
  }

  /*
   * No COMMIT here.
   * Caller must create a fresh challenge and commit
   * the entire transaction atomically.
   */
  return {
    status: "RECOVERY_PREPARED",
    revokedCount: revoked.rowCount,
    freshChallengeRequired: true
  };
}

module.exports = {
  recoverExpiredGmailLock
};