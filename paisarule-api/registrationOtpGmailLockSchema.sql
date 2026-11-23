-- PAISARULE REGISTRATION OTP GMAIL LOCK V1
-- STATUS: LOCAL DESIGN DRAFT ONLY
-- NOT AUTHORIZED FOR PRODUCTION MIGRATION.
--
-- PURPOSE:
-- Enforce FIVE failed OTP attempts across all active
-- registration intents that share one Gmail address.
--
-- Example:
-- Intent A: 3 wrong attempts
-- Intent B: 2 wrong attempts
-- Gmail total: 5 => lock the entire Gmail for 15 min.
--
-- The Gmail key must be HMAC-SHA256 derived using
-- the same server-only rateSecret and normalization
-- contract used by unified issuance.
--
-- Raw Gmail and OTP secrets must not be stored here.
--
-- The lock cannot be bypassed with another intent,
-- browser, device, IP address or challenge ID.
--
-- Production integration of this design is PENDING.

CREATE TABLE paisarule_registration_otp_gmail_security (
    gmail_key CHAR(64) PRIMARY KEY,

    failed_attempts SMALLINT NOT NULL DEFAULT 0,

    locked_until TIMESTAMPTZ,

    last_failure_at TIMESTAMPTZ,

    last_success_at TIMESTAMPTZ,

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pr_gmail_lock_hash_format
        CHECK (gmail_key ~ '^[a-f0-9]{64}$'),

    CONSTRAINT pr_gmail_lock_attempt_range
        CHECK (failed_attempts BETWEEN 0 AND 5),

    CONSTRAINT pr_gmail_lock_requires_five
        CHECK (
            locked_until IS NULL
            OR failed_attempts = 5
        ),

    CONSTRAINT pr_gmail_lock_failure_timestamp
        CHECK (
            failed_attempts = 0
            OR last_failure_at IS NOT NULL
        )
);

CREATE INDEX pr_gmail_lock_expiry_idx
ON paisarule_registration_otp_gmail_security
    (locked_until)
WHERE locked_until IS NOT NULL;


-- REQUIRED SHARED LOCK ORDER:
--
-- 1. BEGIN transaction on one checked-out PG client.
--
-- 2. Acquire per-Gmail transaction advisory lock:
--
--    pg_advisory_xact_lock(927451, hashtext(email))
--
--    email is normalized lowercase Gmail.
--
-- 3. Lock or safely initialize the Gmail security row.
--    SELECT ... FOR UPDATE.
--
-- 4. Read the appropriate OTP challenge row.
--    SELECT ... FOR UPDATE.
--
-- 5. When issuing, acquire Gmail/IP rate-limit
--    advisory locks in the already defined order.
--
-- 6. COMMIT or ROLLBACK.
--
-- Both issuance and verification MUST use the same
-- Gmail advisory lock BEFORE accessing these rows.
--
-- This is needed even when the security row does
-- not yet exist, avoiding insert races.
--
-- Never acquire the Gmail advisory lock after the
-- OTP row lock in another transaction path.


-- ISSUANCE CONTRACT:
--
-- When locked_until > NOW():
--     Reject request as LOCKED.
--
-- When failed_attempts = 5 and lock expired:
--     Permit a new OTP only after normal rate limits.
--     Reset failed_attempts to zero, locked_until NULL.
--     Keep the old OTP challenge invalid.
--
-- When failed_attempts < 5:
--     Creating a different registration intent MUST NOT
--     reset failed_attempts.
--
-- Resend also MUST NOT reset the accumulated
-- Gmail-wide failed-attempt count.
--
-- Rate-limit reservation, challenge replacement and
-- security-state changes share one transaction.
--
-- A new challenge is never issued during an
-- active 15-minute Gmail-wide security lock.


-- VERIFICATION CONTRACT:
--
-- Verify intent ID, Gmail, challenge ID, expiration
-- and delivery_status = 'SENT'.
--
-- Reject expired, consumed, already verified and
-- currently locked challenges.
--
-- Invalid OTP code:
--     Increase Gmail-wide failed_attempts by one.
--     Also update challenge-local failed_attempts
--     without exceeding the five-attempt constraint.
--
-- When Gmail-wide failed_attempts reaches 5:
--     Set locked_until =
--         NOW() + INTERVAL '15 minutes'.
--
-- All intents for the same Gmail are then blocked.
--
-- A correct OTP during an active lock is rejected.
--
-- A correct OTP for an already exhausted challenge
-- must also be rejected.
--
-- After a lock expires, require a NEW challenge.
-- Old challenge IDs cannot be reactivated.
--
-- A successful verification may reset the
-- Gmail-wide failed-attempt counter, but MUST NOT
-- remove any still-active security lock.
--
-- Verification and security-state updates must
-- succeed or fail in the SAME transaction.


-- REGISTRATION CONSUMPTION CONTRACT:
--
-- A successful OTP verification is valid only for
-- its authenticated registration_intent_id.
--
-- Registration submission atomically validates:
--
--     registration_intent_id
--     normalized email
--     challenge_id
--     verified_at IS NOT NULL
--     consumed_at IS NULL
--
-- The matching registration and OTP consumption
-- must commit together.
--
-- One verified challenge cannot create two accounts.
--
-- Changing the registration intent or Gmail requires
-- a new authorized verification flow.


-- ADDITIONAL REQUIREMENTS BEFORE PRODUCTION:
--
-- A. Implement per-Gmail advisory locking in BOTH
--    issuance and verification runtime modules.
--
-- B. Ensure new registration intents are authenticated
--    and issued by the server, not trusted client UUIDs.
--
-- C. Confirm rolling-window request limits still work
--    across Gmail, IP, sessions and registration intents.
--
-- D. Provider delivery must be SENT before verification.
--
-- E. Add PostgreSQL concurrent-transaction tests.
--
-- F. Test lock expiration at exact boundary.
--
-- G. Test cross-intent attempts: 3 + 2 = 5.
--
-- H. Test resend cannot clear failed-attempt counters.
--
-- I. Test registration OTP cannot be replayed.
--
-- J. Review retention, account enumeration and
--    server-authoritative clock behavior.
--
-- K. Review email/intent ownership and abuse controls.
--
-- L. Review provider failure and retry idempotency.
--
-- M. Review lock acquisition order for deadlocks.
--
-- This SQL draft is NOT a complete migration.
-- It provides no triggers and no public API endpoint.