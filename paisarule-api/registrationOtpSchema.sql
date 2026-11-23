-- PAISARULE REGISTRATION OTP SCHEMA V1
-- DESIGN ONLY. NOT EXECUTED AGAINST A DATABASE.
-- Apply later using a reviewed, idempotent migration.
-- All OTP timestamps use server-authoritative UTC timestamptz.

CREATE TABLE IF NOT EXISTS paisarule_registration_otp (
    email TEXT PRIMARY KEY,
    challenge_id UUID NOT NULL,
    otp_salt TEXT NOT NULL,
    otp_digest TEXT NOT NULL,
    issued_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    resend_after TIMESTAMPTZ NOT NULL,
    failed_attempts SMALLINT NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,
    verified_at TIMESTAMPTZ,
    consumed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pr_otp_gmail_format
        CHECK (
            email = LOWER(BTRIM(email))
            AND email ~ '^[a-z0-9._%+-]+@gmail[.]com$'
        ),

    CONSTRAINT pr_otp_digest_format
        CHECK (otp_digest ~ '^[a-f0-9]{64}$'),

    CONSTRAINT pr_otp_salt_format
        CHECK (otp_salt ~ '^[a-f0-9]{32}$'),

    CONSTRAINT pr_otp_attempts_range
        CHECK (failed_attempts BETWEEN 0 AND 5),

    CONSTRAINT pr_otp_valid_expiry
        CHECK (expires_at = issued_at + INTERVAL '10 minutes'),

    CONSTRAINT pr_otp_valid_resend
        CHECK (resend_after = issued_at + INTERVAL '60 seconds'),

    CONSTRAINT pr_otp_lock_requires_five_failures
        CHECK (
            locked_until IS NULL OR failed_attempts = 5
        ),

    CONSTRAINT pr_otp_verified_not_consumed_early
        CHECK (
            consumed_at IS NULL OR verified_at IS NOT NULL
        )
);

CREATE UNIQUE INDEX IF NOT EXISTS
    pr_registration_otp_challenge_unique
ON paisarule_registration_otp (challenge_id);

-- Important transaction contracts for implementation:
--
-- 1. SELECT ... FOR UPDATE before modifying a challenge.
--
-- 2. Request / resend:
--    Reject if locked_until > NOW().
--    Reject if resend_after > NOW().
--    Never reset failed attempts while locked.
--    Generate a fresh challenge ID, salt and digest.
--
-- 3. Verification:
--    Reject if locked_until > NOW().
--    Reject if expires_at <= NOW().
--    Reject if verified_at or consumed_at is not null.
--    Compare OTP digest using timing-safe comparison.
--    On fifth wrong attempt:
--      failed_attempts = 5
--      locked_until = NOW() + INTERVAL '15 minutes'
--
-- 4. After lock expiry:
--    Permit only a fresh OTP issuance.
--    Reset attempt counter in that issuance transaction.
--    Never unlock the old challenge for verification.
--
-- 5. Registration submission:
--    Require a verified, unconsumed challenge.
--    Bind it to the same verified email.
--    Consume it atomically with registration creation.
--
-- 6. Implement separate per-email and per-IP rate limits.
--    Do not return OTP, digest, salt, or secret to the client.
--
-- 7. Do not send email while holding a database row lock.
--    Implement delivery state and safe retry separately.
--
-- 8. The OTP core is currently local-only.
--    This schema does not activate any live endpoint.