-- PAISARULE C-ADMIN-R21
-- DESIGN ONLY. NOT EXECUTED.
-- No plaintext OTP storage.
-- OTP verification and delivery are not active.

CREATE TABLE paisarule_admin.otp_challenges (
  challenge_id UUID PRIMARY KEY,
  admin_id TEXT NOT NULL
    REFERENCES paisarule_admin.admins(admin_id),
  channel TEXT NOT NULL
    CHECK (channel = 'EMAIL'),
  delivery_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (delivery_status IN (
      'PENDING',
      'PROVIDER_ACCEPTED',
      'DELIVERY_FAILED',
      'DELIVERY_UNCERTAIN'
    )),
  otp_hash CHAR(64) NOT NULL
    CHECK (otp_hash ~ '^[0-9a-f]{64}$'),
  failed_attempts INTEGER NOT NULL DEFAULT 0
    CHECK (failed_attempts BETWEEN 0 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  CONSTRAINT valid_otp_expiry
    CHECK (expires_at > created_at)
);

CREATE INDEX otp_challenge_admin_idx
  ON paisarule_admin.otp_challenges
  (admin_id, expires_at);

-- Future verification must enforce:
-- Cryptographic keyed OTP digest.
-- Maximum five failed attempts.
-- Short expiry and one-time use.
-- Per-account and per-source rate limiting.
-- Verified delivery before identity-proof issuance.
-- No default Admin identity or OTP.