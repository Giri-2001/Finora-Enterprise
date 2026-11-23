-- PAISARULE REGISTRATION OTP SCHEMA V2
-- STATUS: DESIGN DRAFT ONLY
-- DO NOT EXECUTE AS PRODUCTION MIGRATION.
--
-- This file is a candidate fresh-install schema.
-- Existing V1 tables are not modified by this file.
-- Do not run both V1 and V2 CREATE TABLE scripts.
--
-- Parent registration-intent persistence and its
-- ownership validation still require implementation.
--
-- CRITICAL SECURITY CONTRACTS:
--
-- 1. Registration intent identifies one application.
-- 2. Challenge identifies the currently issued OTP.
-- 3. Request identifies its email delivery event.
-- 4. New business can use the same verified Gmail
--    with a DIFFERENT registration intent.
-- 5. Same intent cannot replay a verified challenge.
-- 6. Verification must JOIN current delivery event
--    and require delivery_status = 'SENT'.
-- 7. Intent + challenge + email must match atomically.
-- 8. Registration submission must consume verification
--    under the SAME transaction as the registration.
-- 9. All timestamps originate from PostgreSQL.
-- 10. Email/IP rate limits apply across ALL intents.
-- 11. A new intent must not bypass an active Gmail
--     verification failure lock (implementation pending).
-- 12. Email sending happens outside DB transactions.
-- 13. Trusted IP extraction remains pending.
-- 14. No plaintext OTP or password is persisted.
--
-- REQUIRED CREATION ORDER:
-- Rate event table first, OTP table second.

CREATE TABLE paisarule_otp_request_events (
    request_id UUID PRIMARY KEY,
    challenge_id UUID NOT NULL,

    gmail_key CHAR(64) NOT NULL,
    ip_key CHAR(64) NOT NULL,

    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    delivery_status TEXT NOT NULL DEFAULT 'RESERVED',
    delivery_updated_at TIMESTAMPTZ,
    provider_message_id TEXT,

    CONSTRAINT pr_v2_gmail_hash
        CHECK (gmail_key ~ '^[a-f0-9]{64}$'),

    CONSTRAINT pr_v2_ip_hash
        CHECK (ip_key ~ '^[a-f0-9]{64}$'),

    CONSTRAINT pr_v2_delivery_state
        CHECK (
            delivery_status IN (
                'RESERVED',
                'SENT',
                'FAILED'
            )
        ),

    CONSTRAINT pr_v2_delivery_timestamp
        CHECK (
            (
                delivery_status = 'RESERVED'
                AND delivery_updated_at IS NULL
            )
            OR
            (
                delivery_status IN ('SENT', 'FAILED')
                AND delivery_updated_at IS NOT NULL
            )
        ),

    CONSTRAINT pr_v2_request_challenge_unique
        UNIQUE (request_id, challenge_id)
);

CREATE INDEX pr_v2_gmail_time_idx
ON paisarule_otp_request_events
    (gmail_key, requested_at DESC);

CREATE INDEX pr_v2_ip_time_idx
ON paisarule_otp_request_events
    (ip_key, requested_at DESC);

CREATE INDEX pr_v2_pending_delivery_idx
ON paisarule_otp_request_events
    (requested_at)
WHERE delivery_status = 'RESERVED';


CREATE TABLE paisarule_registration_otp (
    registration_intent_id UUID PRIMARY KEY,

    email TEXT NOT NULL,

    challenge_id UUID NOT NULL UNIQUE,
    request_id UUID NOT NULL UNIQUE,

    otp_salt TEXT NOT NULL,
    otp_digest TEXT NOT NULL,

    issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    resend_after TIMESTAMPTZ NOT NULL,

    failed_attempts SMALLINT NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,

    verified_at TIMESTAMPTZ,
    consumed_at TIMESTAMPTZ,

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pr_v2_gmail_format
        CHECK (
            email = LOWER(BTRIM(email))
            AND email ~ '^[a-z0-9._%+-]+@gmail[.]com$'
        ),

    CONSTRAINT pr_v2_otp_salt
        CHECK (otp_salt ~ '^[a-f0-9]{32}$'),

    CONSTRAINT pr_v2_otp_digest
        CHECK (otp_digest ~ '^[a-f0-9]{64}$'),

    CONSTRAINT pr_v2_attempt_range
        CHECK (failed_attempts BETWEEN 0 AND 5),

    CONSTRAINT pr_v2_otp_expiry
        CHECK (
            expires_at =
            issued_at + INTERVAL '10 minutes'
        ),

    CONSTRAINT pr_v2_otp_resend
        CHECK (
            resend_after =
            issued_at + INTERVAL '60 seconds'
        ),

    CONSTRAINT pr_v2_lock_attempts
        CHECK (
            locked_until IS NULL
            OR failed_attempts = 5
        ),

    CONSTRAINT pr_v2_consumption_order
        CHECK (
            consumed_at IS NULL
            OR verified_at IS NOT NULL
        ),

    CONSTRAINT pr_v2_request_challenge_fk
        FOREIGN KEY (request_id, challenge_id)
        REFERENCES paisarule_otp_request_events
            (request_id, challenge_id)
);

CREATE INDEX pr_v2_otp_email_idx
ON paisarule_registration_otp (email);

CREATE INDEX pr_v2_otp_active_idx
ON paisarule_registration_otp
    (expires_at)
WHERE consumed_at IS NULL;


-- VERIFICATION TRANSACTION CONTRACT:
--
-- BEGIN
-- SELECT the matching intent + email + challenge
-- FOR UPDATE.
--
-- JOIN the current event using BOTH request_id
-- and challenge_id.
--
-- Require delivery_status = 'SENT'.
--
-- Reject expired, consumed, already verified or
-- locked challenges.
--
-- Atomically update verified_at on success.
-- COMMIT.
--
-- REGISTRATION SUBMISSION CONTRACT:
--
-- In one transaction, validate that intent,
-- Gmail and challenge belong to the same verified
-- registration.
--
-- Lock the OTP row; ensure consumed_at IS NULL.
-- Insert the registration and mark consumed_at.
-- Both changes must commit together.
--
-- Do not create a new intent based solely on a
-- caller-supplied UUID. Ownership must be bound
-- to a server-issued registration session.
--
-- IMPORTANT:
-- This schema alone does not enforce Gmail-wide
-- failed-attempt locking across multiple intents.
-- A separate server-authoritative lock mechanism
-- is required before any public OTP endpoint.
--
-- SQL COMPATIBILITY, MIGRATION SAFETY, ACTUAL
-- CONCURRENCY AND PROVIDER DELIVERY ARE UNTESTED.