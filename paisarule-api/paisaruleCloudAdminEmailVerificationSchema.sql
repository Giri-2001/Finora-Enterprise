-- PAISARULE C-ADMIN-R32-A
-- INITIAL EMAIL OWNERSHIP VERIFICATION ONLY
-- DESIGN ONLY. DO NOT EXECUTE.
-- Separate from Admin Login OTP challenges.

CREATE TABLE paisarule_admin.email_verification_challenges (
  challenge_id UUID PRIMARY KEY,
  admin_id TEXT NOT NULL
    REFERENCES paisarule_admin.admin_emails(admin_id),
  email TEXT NOT NULL,
  otp_hash CHAR(64) NOT NULL
    CHECK (otp_hash ~ '^[0-9a-f]{64}$'),
  failed_attempts INTEGER NOT NULL DEFAULT 0
    CHECK (failed_attempts BETWEEN 0 AND 5),
  delivery_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (delivery_status IN ('PENDING',
      'PROVIDER_ACCEPTED', 'DELIVERY_FAILED',
      'DELIVERY_UNCERTAIN')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  CONSTRAINT valid_email_verification_expiry
    CHECK (expires_at > created_at
      AND expires_at <= created_at + INTERVAL '5 minutes')
);

CREATE INDEX email_verification_admin_idx
  ON paisarule_admin.email_verification_challenges
  (admin_id, created_at);

-- Enrollment OTP must never create a Login session.
-- Verify email against the enrolled Admin email row.
-- Use atomic claim and verified_at update.
-- Enforce resend cooldown and account rate limits.
-- No default Admin, Email, PIN or OTP.