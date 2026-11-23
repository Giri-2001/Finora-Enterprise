-- PAISARULE OTP REVOCATION ADDENDUM V2
-- STATUS: LOCAL DESIGN ONLY.
-- DO NOT EXECUTE ON RAILWAY.
--
-- This addendum is intended for the V2 draft schema.
-- It is NOT a production migration.
-- No production OTP tables exist at time of design.
--
-- IMPORTANT:
-- The V2 runtime issuance and verification modules
-- must be adapted before this schema can be used.

ALTER TABLE paisarule_registration_otp
ADD COLUMN revoked_at TIMESTAMPTZ;

ALTER TABLE paisarule_registration_otp
ADD CONSTRAINT pr_v2_revocation_time
CHECK (
    revoked_at IS NULL
    OR revoked_at >= issued_at
);

CREATE INDEX pr_v2_otp_revocation_lookup_idx
ON paisarule_registration_otp
    (email, registration_intent_id)
WHERE revoked_at IS NULL
  AND verified_at IS NULL
  AND consumed_at IS NULL;


-- RECOVERY TRANSACTION CONTRACT
--
-- 1. BEGIN on ONE checked-out PostgreSQL client.
--
-- 2. Acquire Gmail advisory transaction lock:
--    pg_advisory_xact_lock(927451, hashtext(email))
--
-- 3. SELECT Gmail security row FOR UPDATE.
--
-- 4. Require failed_attempts = 5,
--    locked_until IS NOT NULL, and
--    locked_until <= NOW().
--
-- 5. Revoke ALL still-unverified active challenges
--    for this normalized Gmail address:
--
-- UPDATE paisarule_registration_otp
-- SET revoked_at = NOW(),
--     updated_at = NOW()
-- WHERE email = $1
--   AND revoked_at IS NULL
--   AND verified_at IS NULL
--   AND consumed_at IS NULL;
--
-- The application must check the update result
-- and reject unexpected database failures.
--
-- 6. Reset the locked Gmail security row:
--
-- UPDATE paisarule_registration_otp_gmail_security
-- SET failed_attempts = 0,
--     locked_until = NULL,
--     updated_at = NOW()
-- WHERE gmail_key = $1
--   AND failed_attempts = 5
--   AND locked_until IS NOT NULL
--   AND locked_until <= NOW()
-- RETURNING gmail_key;
--
-- The update must return exactly one row.
--
-- 7. Check ordinary Gmail/IP rate limits and
--    issue a completely NEW challenge with new
--    request_id, challenge_id, salt and digest.
--
-- 8. COMMIT only after all required writes succeed.
--    Any error must ROLLBACK everything.
--
-- Do not commit the Gmail reset separately from
-- revocation and the fresh OTP issuance.
--
-- IMPORTANT:
-- The current V2 runtime returns
-- RECOVERY_NOT_READY and does NOT perform recovery.
-- That behavior must remain until the complete
-- unified recovery transaction is implemented.
--
-- VERIFICATION REQUIREMENT:
--
-- A verifier must require revoked_at IS NULL
-- together with current registration intent,
-- challenge, email, expiration, failure limits
-- and confirmed delivery_status = 'SENT'.
--
-- Verified or consumed challenges must not be
-- reused or reassigned to a different intent.
--
-- RESEND REQUIREMENT:
--
-- Replacement challenges must invalidate the old
-- challenge and set revoked_at = NULL ONLY on the
-- newly issued challenge, within the same transaction.
--
-- FAIL-CLOSED REQUIREMENT:
--
-- Never use an old challenge after recovery.
-- Never allow a new intent to bypass Gmail lock.
-- Never reset the Gmail counter before old pending
-- challenges have been revoked.
--
-- MIGRATION REQUIREMENTS:
--
-- Review creation order and all named constraints.
-- Execute on an isolated PostgreSQL test database.
-- Test rollback and concurrent transactions.
-- Verify delivery and registration consumption.
-- Explicit authorization is required before
-- any production PostgreSQL migration.