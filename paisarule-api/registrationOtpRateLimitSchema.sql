-- PAISARULE OTP RATE LIMIT SCHEMA V1
-- LOCAL DESIGN ONLY - DO NOT RUN IN PRODUCTION YET.
--
-- Store only HMAC-SHA256 keyed identifiers, never raw IP.
-- Never store OTP code, OTP secret or plaintext password.
--
-- gmail_key: HMAC-SHA256 of normalized Gmail.
-- ip_key: HMAC-SHA256 of trusted, normalized client IP.
-- Keys must be derived using a server-only secret.
-- That secret must not be exposed to client applications.
--
-- This table records accepted OTP issuance reservations.
-- FAILED delivery still counts toward abuse prevention.
-- Rejected rate-limit requests do not create a reservation.

CREATE TABLE IF NOT EXISTS paisarule_otp_request_events (
    request_id UUID PRIMARY KEY,
    challenge_id UUID NOT NULL,
    gmail_key CHAR(64) NOT NULL,
    ip_key CHAR(64) NOT NULL,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    delivery_status TEXT NOT NULL DEFAULT 'RESERVED',
    delivery_updated_at TIMESTAMPTZ,
    provider_message_id TEXT,

    CONSTRAINT pr_otp_rate_gmail_hash
        CHECK (gmail_key ~ '^[a-f0-9]{64}$'),

    CONSTRAINT pr_otp_rate_ip_hash
        CHECK (ip_key ~ '^[a-f0-9]{64}$'),

    CONSTRAINT pr_otp_rate_delivery_status
        CHECK (
            delivery_status IN (
                'RESERVED',
                'SENT',
                'FAILED'
            )
        ),

    CONSTRAINT pr_otp_rate_delivery_timestamp
        CHECK (
            (delivery_status = 'RESERVED'
             AND delivery_updated_at IS NULL)
            OR
            (delivery_status IN ('SENT', 'FAILED')
             AND delivery_updated_at IS NOT NULL)
        )
);

CREATE INDEX IF NOT EXISTS
    pr_otp_events_gmail_time_idx
ON paisarule_otp_request_events
    (gmail_key, requested_at DESC);

CREATE INDEX IF NOT EXISTS
    pr_otp_events_ip_time_idx
ON paisarule_otp_request_events
    (ip_key, requested_at DESC);

CREATE INDEX IF NOT EXISTS
    pr_otp_events_delivery_idx
ON paisarule_otp_request_events
    (delivery_status, requested_at)
WHERE delivery_status = 'RESERVED';

-- ATOMIC ISSUANCE CONTRACT (implementation pending):
--
-- 1. Start one PostgreSQL transaction.
--
-- 2. Acquire per-Gmail and per-IP transaction advisory locks
--    in a consistent order. Use separate namespaces.
--    All issuance callers MUST follow the same ordering.
--
-- 3. Use database NOW() for all rate window decisions.
--
-- 4. Count all committed reservations in the windows:
--
--    gmail_key:
--      last 60 minutes: maximum 5
--      last 24 hours: maximum 12
--
--    ip_key:
--      last 60 minutes: maximum 20
--
-- 5. Reject when an applicable limit is already reached.
--    Count the new request only when a reservation and
--    its corresponding OTP challenge are committed together.
--
-- 6. Apply the existing 60-second resend cooldown and
--    15-minute OTP lock inside the same transaction.
--
-- 7. Insert request event as RESERVED and issue OTP in
--    the same transaction, then COMMIT.
--
-- 8. Deliver email OUTSIDE the PostgreSQL transaction.
--    A provider response must match the exact request_id
--    and challenge_id before updating SENT or FAILED.
--
-- 9. Never show OTP_SENT to the client before the email
--    provider confirms acceptance of the message.
--
-- 10. On delivery failure, do not bypass rate limits.
--     Design a bounded retry process with idempotency.
--
-- 11. Use only a trusted reverse-proxy client-IP source.
--     Never trust an arbitrary X-Forwarded-For value.
--
-- 12. Implement a scheduled retention policy after
--     considering abuse-monitoring and audit requirements.
--     Do not delete records within active rate windows.
--
-- 13. Public API responses must never expose gmail_key,
--     ip_key, OTP code, provider secret or raw error payload.
--
-- 14. This file creates NO trigger, scheduled job, API
--     endpoint or automatic production migration.