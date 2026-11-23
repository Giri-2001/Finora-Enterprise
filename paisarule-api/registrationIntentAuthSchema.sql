-- PAISARULE REGISTRATION INTENT AUTH V1
-- LOCAL DESIGN DRAFT ONLY.
-- DO NOT EXECUTE ON PRODUCTION.
--
-- Purpose:
-- Bind OTP operations to a server-issued registration
-- intent and a bearer credential whose raw value is
-- NEVER stored in PostgreSQL.
--
-- All CREATE and ALTER statements below are proposals.
-- Migration order, runtime and concurrency are pending.

CREATE TABLE paisarule_registration_intents (
    registration_intent_id UUID PRIMARY KEY,

    email TEXT NOT NULL,

    -- HMAC-SHA256 of a server-generated high-entropy
    -- registration authorization token.
    -- HMAC secret must stay on the trusted server.
    token_digest CHAR(64) NOT NULL UNIQUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,

    revoked_at TIMESTAMPTZ,
    consumed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pr_intent_normalized_gmail
      CHECK (
        email = lower(btrim(email))
        AND email ~ '^[a-z0-9._%+-]+@gmail[.]com$'
      ),

    CONSTRAINT pr_intent_token_digest_format
      CHECK (token_digest ~ '^[0-9a-f]{64}$'),

    CONSTRAINT pr_intent_expiry_after_creation
      CHECK (expires_at > created_at),

    CONSTRAINT pr_intent_email_scope_unique
      UNIQUE (registration_intent_id, email)
);

CREATE INDEX pr_intent_expiry_idx
ON paisarule_registration_intents (expires_at);

-- V2 OTP schema is a separate unexecuted draft.
-- Apply this FK only after migration ordering review.
--
-- This FK prevents an OTP row from referencing
-- a different email for the same intent.
-- It does NOT prove bearer authorization.
ALTER TABLE paisarule_registration_otp
ADD CONSTRAINT pr_v2_otp_authorized_intent_fk
FOREIGN KEY (registration_intent_id, email)
REFERENCES paisarule_registration_intents
  (registration_intent_id, email)
ON UPDATE RESTRICT
ON DELETE RESTRICT;


-- RUNTIME AUTHORIZATION CONTRACT
--
-- 1. The server generates:
--    a cryptographically random intent UUID
--    and an independent high-entropy bearer token.
--
-- 2. Store ONLY HMAC-SHA256(token) in token_digest.
--    Do not put raw tokens into logs, SQL or URL paths.
--
-- 3. Server resolves and authenticates the token.
--    Never trust registration_intent_id by itself.
--
-- 4. Authorization must use one checked-out
--    PostgreSQL client and a controlled transaction.
--
-- 5. For OTP issuance and verification, keep
--    consistent deadlock-safe lock ordering:
--    Gmail advisory transaction lock,
--    Gmail security row lock,
--    registration intent row FOR UPDATE,
--    then OTP challenge row FOR UPDATE.
--
-- 6. Validate intent UUID + Gmail + token digest
--    and require all of the following:
--    revoked_at IS NULL
--    consumed_at IS NULL
--    expires_at > clock_timestamp()
--
-- 7. The token digest comparison must be scoped
--    to the intended registration intent.
--    No cross-intent token reuse.
--
-- 8. Application must not permit email changes
--    after intent creation. Enforce immutability
--    in runtime and review DB-level enforcement.
--
-- 9. OTP issuance and verification must fail
--    closed if intent authentication fails.
--
-- 10. Final business registration must
--     atomically validate authorized intent,
--     consume VERIFIED OTP exactly once and mark
--     intent consumed in the same business
--     registration transaction.
--
-- 11. A verified OTP is NOT automatically a
--     completed business registration.
--
-- 12. A database FK alone is NOT authentication.
--     This SQL design does NOT implement
--     endpoint authorization or ownership checks.
--
-- 13. Never expose raw bearer tokens, OTP codes,
--     OTP digests or HMAC secrets in API responses
--     except the initial token delivered securely
--     to the intended registration client.
--
-- SECURITY REVIEW PENDING:
-- Token issuance and secure client transport;
-- token expiration policy and renewal policy;
-- immutable email enforcement;
-- session cookie / CSRF rules for website;
-- replay and concurrency tests;
-- provider delivery SENT/FAILED lifecycle;
-- final registration idempotency and consumption;
-- migration on an isolated test PostgreSQL database.
--
-- PRODUCTION MIGRATION: HOLD
-- RAILWAY DEPLOYMENT: HOLD