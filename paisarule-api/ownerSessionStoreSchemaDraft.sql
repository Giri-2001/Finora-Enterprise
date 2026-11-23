-- PAISARULE OWNER SESSION STORE V1
-- DESIGN DRAFT ONLY.
-- DO NOT EXECUTE ON PRODUCTION.
-- DO NOT EXECUTE ON TEST POSTGRESQL YET.
--
-- Scope: REAL Owner login sessions.
-- Control Center admin authentication requires
-- a separate privileged identity/session system.
--
-- No customer records, loans, collections,
-- business reports, passwords or encryption
-- decryption keys belong in this table.
--
-- This table does not implement E2EE.

CREATE TABLE paisarule_owner_sessions (
    session_id UUID PRIMARY KEY,

    owner_id TEXT NOT NULL,
    branch_id TEXT NOT NULL,

    -- SHA256 digest of a cryptographically
    -- random 256-bit bearer session token.
    -- Raw bearer tokens must never be stored.
    token_digest CHAR(64) NOT NULL UNIQUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,

    revoked_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pr_session_owner_nonempty
      CHECK (length(btrim(owner_id)) > 0),

    CONSTRAINT pr_session_branch_nonempty
      CHECK (length(btrim(branch_id)) > 0),

    CONSTRAINT pr_session_digest_format
      CHECK (token_digest ~ '^[0-9a-f]{64}$'),

    CONSTRAINT pr_session_expiry_valid
      CHECK (expires_at > created_at),

    CONSTRAINT pr_session_revocation_valid
      CHECK (
        revoked_at IS NULL
        OR revoked_at >= created_at
      )
);

-- Strict single-session concurrency guard.
-- A non-revoked session reserves the Owner slot.
--
-- Expired sessions MUST be revoked by the trusted
-- server inside the next login transaction before
-- another session can be inserted.
--
-- Never treat SQL current time in a partial index
-- as a dynamic active-session condition.

CREATE UNIQUE INDEX pr_owner_single_session_idx
ON paisarule_owner_sessions (owner_id)
WHERE revoked_at IS NULL;

CREATE INDEX pr_owner_session_branch_idx
ON paisarule_owner_sessions (branch_id);

CREATE INDEX pr_owner_session_expiry_idx
ON paisarule_owner_sessions (expires_at);

-- REQUIRED FUTURE LOGIN TRANSACTION:
--
-- 1. Authenticate Owner password securely.
-- 2. BEGIN on one trusted PostgreSQL client.
-- 3. Lock the Owner identity row FOR UPDATE,
--    or use an equivalent per-Owner transaction
--    advisory lock to serialize logins.
-- 4. Inspect existing session.
-- 5. If existing session is active and not expired:
--      reject login with ALREADY_LOGGED_IN.
-- 6. If expired:
--      revoke expired session in this transaction.
-- 7. Insert one new random session ID and
--    token_digest with exact Owner/Branch scope.
-- 8. COMMIT.
-- 9. Send raw bearer token through HTTPS only
--    to the authenticated Owner client.
--
-- Concurrent logins must not both succeed.
-- Unique index is the final DB-level guard.
--
-- REMOTE LOGOUT REQUIREMENT:
-- Verify Owner recovery authorization first.
-- Never revoke another device automatically
-- merely because a new login was attempted.
--
-- SESSION EXPIRY REQUIREMENT:
-- Sliding idle expiry must be renewed by trusted
-- server activity and checked on every request.
-- Revocation and renewal must be concurrency safe.
--
-- BRANCH SCOPE REQUIREMENT:
-- Resolve owner_id and branch_id from trusted
-- server records, not frontend request claims.
--
-- ADMIN PRIVACY REQUIREMENT:
-- Control Center metadata is separate from
-- Owner Business Data. Admin endpoints must
-- never receive decrypted business records.
--
-- E2EE REQUIREMENT (SEPARATE PHASE):
-- Owner data is encrypted on the client.
-- Decryption keys must not be held by PAISARULE
-- admin or the ordinary application server.
-- Multi-device key recovery needs its own design.
--
-- PENDING:
-- Owner identity schema and FK compatibility.
-- Session issuance and secure cookie/token transport.
-- Sliding expiry and recovery implementation.
-- Real PostgreSQL isolation and concurrency tests.
-- E2EE key management and security assessment.
--
-- PRODUCTION MIGRATION: HOLD.
-- RAILWAY DEPLOYMENT: HOLD.