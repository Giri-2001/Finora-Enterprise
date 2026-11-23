-- PAISARULE_C_ADMIN_R5
-- Master Admin cloud session schema.
-- DESIGN ONLY. DO NOT RUN AGAINST PRODUCTION WITHOUT APPROVAL.
-- Separate namespace; no changes to Owner/Loan/Wallet tables.

CREATE SCHEMA IF NOT EXISTS paisarule_admin;

CREATE TABLE paisarule_admin.admins (
  admin_id TEXT PRIMARY KEY,
  role TEXT NOT NULL
    CHECK (role = 'MASTER_ADMIN'),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE paisarule_admin.sessions (
  session_id UUID PRIMARY KEY,
  admin_id TEXT NOT NULL REFERENCES
    paisarule_admin.admins(admin_id),
  token_hash CHAR(64) NOT NULL UNIQUE,
  step_up_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  CONSTRAINT valid_session_expiry
    CHECK (expires_at > created_at),
  CONSTRAINT valid_token_hash
    CHECK (token_hash ~ '^[0-9a-f]{64}$')
);

CREATE INDEX admin_sessions_active_idx
  ON paisarule_admin.sessions
  (admin_id, expires_at)
  WHERE revoked_at IS NULL;

-- Admin identity enrollment, PIN verification material,
-- MFA proofs and retry counters are NOT implemented here.
-- They require separately reviewed migrations and services.