-- PAISARULE USERNAME SHARED RATE LIMIT
-- SCHEMA DRAFT ONLY - NOT AN APPLIED MIGRATION
--
-- NEVER EXECUTE AGAINST PRODUCTION WITHOUT
-- EXPLICIT AUTHORIZATION AND A REVIEWED MIGRATION.
--
-- Isolated test validation must precede deployment.
--
-- This table is NOT sufficient to enforce quotas.
-- A future trusted server-side transactional service
-- must enforce global and peer limits atomically.
--
-- Trusted proxy client identity is NOT implemented.
-- Do not trust arbitrary X-Forwarded-For values.
--
-- Peer identities must be generated using HMAC-SHA256
-- with an independently managed secret.
-- Do not store raw IP addresses here.
--
-- A unique row per (scope, digest, window).
-- The global digest is a server-defined constant
-- digest, not a client-provided value.
--
-- Window boundaries, atomic increments, rejection
-- behavior, retention, cleanup, DB permissions,
-- and outage handling need separate verification.

CREATE TABLE IF NOT EXISTS
public.paisarule_username_rate_limit_windows
(
    scope TEXT NOT NULL,

    subject_digest BYTEA NOT NULL,

    window_start TIMESTAMPTZ NOT NULL,

    hit_count INTEGER NOT NULL DEFAULT 0,

    created_at TIMESTAMPTZ NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMPTZ NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT paisarule_username_rl_scope_chk
        CHECK (scope IN ('GLOBAL', 'PEER')),

    CONSTRAINT paisarule_username_rl_digest_chk
        CHECK (octet_length(subject_digest) = 32),

    CONSTRAINT paisarule_username_rl_count_chk
        CHECK (hit_count >= 0),

    CONSTRAINT paisarule_username_rl_pk
        PRIMARY KEY (
            scope,
            subject_digest,
            window_start
        )
);

-- Supports future cleanup of expired windows.
-- Cleanup must be implemented and tested separately.

CREATE INDEX IF NOT EXISTS
paisarule_username_rl_window_idx
ON public.paisarule_username_rate_limit_windows
(window_start);

-- Future implementation requirements:
--
-- 1. Begin database transaction.
-- 2. Obtain a transaction-scoped synchronization
--    mechanism covering the global quota.
-- 3. Validate server-generated global and peer keys.
-- 4. Check/increment GLOBAL and PEER counters
--    using atomic PostgreSQL operations.
-- 5. A rejected request must not partially consume
--    quota or leave inconsistent counters.
-- 6. Commit only after both limits succeed.
-- 7. Return HTTP 429 with Retry-After on quota denial.
-- 8. Return fail-closed 503 on database failure.
-- 9. Never fall back to process-local counters as
--    a substitute for required shared enforcement.
-- 10. Keep this separate from Owner business tables.
--
-- NOT YET IMPLEMENTED:
-- Trusted proxy identity
-- Transactional increment repository
-- HMAC secret management
-- Expiration and retention cleanup
-- Least-privilege database role
-- Multi-instance concurrency tests