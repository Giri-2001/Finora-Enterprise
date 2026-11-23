-- PAISARULE C-ADMIN-R50-A
-- MIGRATION V5 - PERSISTENT BOOTSTRAP GRANTS
-- REVIEW DRAFT ONLY. DO NOT EXECUTE.
-- Requires V3 and V4.
-- Grants must be provisioned through a trusted operator workflow.
-- Never expose grant secrets through HTTP, logs or source code.

BEGIN;

CREATE TABLE paisarule_admin.bootstrap_grants (
  grant_id UUID PRIMARY KEY,

  admin_id TEXT NOT NULL
    CHECK (length(admin_id) BETWEEN 3 AND 128),

  scope TEXT NOT NULL
    CHECK (scope IN (
      'ADMIN_ENROLL',
      'EMAIL_ENROLL',
      'EMAIL_OTP_ISSUE',
      'ADMIN_ACTIVATE'
    )),

  secret_hash CHAR(64) NOT NULL
    CHECK (secret_hash ~ '^[0-9a-f]{64}$'),

  failed_attempts INTEGER NOT NULL DEFAULT 0
    CHECK (failed_attempts BETWEEN 0 AND 3),

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  expires_at TIMESTAMPTZ NOT NULL,

  consumed_at TIMESTAMPTZ,

  revoked_at TIMESTAMPTZ,

  CONSTRAINT valid_bootstrap_expiry
    CHECK (
      expires_at > created_at
      AND expires_at <= created_at + INTERVAL '15 minutes'
    ),

  CONSTRAINT valid_bootstrap_consumption
    CHECK (
      consumed_at IS NULL
      OR consumed_at >= created_at
    ),

  CONSTRAINT valid_bootstrap_revocation
    CHECK (
      revoked_at IS NULL
      OR revoked_at >= created_at
    )
);

-- One unconsumed, non-revoked grant per operation.
-- Expired grants must be revoked before replacement.
CREATE UNIQUE INDEX bootstrap_active_scope_idx
  ON paisarule_admin.bootstrap_grants
  (scope)
  WHERE consumed_at IS NULL AND revoked_at IS NULL;

CREATE INDEX bootstrap_grant_expiry_idx
  ON paisarule_admin.bootstrap_grants
  (expires_at);

COMMIT;