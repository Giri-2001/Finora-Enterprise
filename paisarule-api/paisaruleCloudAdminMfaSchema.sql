-- PAISARULE_C_ADMIN_R12
-- DESIGN ONLY: DO NOT APPLY TO PRODUCTION.
-- This table stores proof hashes, never plaintext OTPs.
-- Proof creation requires independent MFA verification.

CREATE TABLE paisarule_admin.identity_proofs (
  proof_hash CHAR(64) PRIMARY KEY
    CHECK (proof_hash ~ '^[0-9a-f]{64}$'),
  admin_id TEXT NOT NULL
    REFERENCES paisarule_admin.admins(admin_id),
  verified_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT valid_proof_expiry
    CHECK (expires_at > verified_at)
);

CREATE INDEX admin_identity_proofs_expiry_idx
  ON paisarule_admin.identity_proofs(expires_at);

-- No default Admin identity, PIN or OTP.
-- No MFA challenge issuing or verification route is
-- activated by this schema alone.