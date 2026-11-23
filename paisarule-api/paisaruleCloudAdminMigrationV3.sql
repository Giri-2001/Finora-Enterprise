-- PAISARULE C-ADMIN-R35-A-F1
-- INITIAL CREATION REVIEW DRAFT ONLY
-- NOT EXECUTED. NOT APPROVED FOR PRODUCTION.
BEGIN;

-- PAISARULE C-ADMIN-R31-A
-- REVIEW DRAFT ONLY. DO NOT EXECUTE.

-- PAISARULE_C_ADMIN_R18
-- MASTER ADMIN CLOUD DATABASE MIGRATION V1
--
-- REVIEWED SOURCE COMBINATION ONLY.
-- NOT EXECUTED.
--
-- Requires explicit authorization before deployment.
-- Dedicated PAISARULE Master Admin namespace.
-- No default Admin account.
-- No default PIN.
-- No Owner/Wallet/Loan/Collection modifications.
--
-- This is an initial-creation migration, not an
-- automatic upgrade of an existing Admin schema.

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

-- PAISARULE_C_ADMIN_R6_F1
-- DESIGN ONLY. NEVER EXECUTE WITHOUT EXPLICIT APPROVAL.

CREATE TABLE paisarule_admin.pin_credentials (
  admin_id TEXT PRIMARY KEY
    REFERENCES paisarule_admin.admins(admin_id),
  pin_salt CHAR(32) NOT NULL
    CHECK (pin_salt ~ '^[0-9a-f]{32}$'),
  pin_hash CHAR(64) NOT NULL
    CHECK (pin_hash ~ '^[0-9a-f]{64}$'),
  failed_attempts INTEGER NOT NULL DEFAULT 0
    CHECK (failed_attempts >= 0),
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- No default PIN. No device-local credential import.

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

-- PAISARULE C-ADMIN-R22
-- DESIGN ONLY. NOT EXECUTED.
-- Dedicated verified Master Admin email.
-- No default email or account.

CREATE TABLE paisarule_admin.admin_emails (
  admin_id TEXT PRIMARY KEY
    REFERENCES paisarule_admin.admins(admin_id),
  email TEXT NOT NULL UNIQUE,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT admin_email_length
    CHECK (length(email) BETWEEN 3 AND 254),
  CONSTRAINT admin_email_lowercase
    CHECK (email = lower(email))
);

-- Email ownership must be verified before
-- any login OTP is delivered or accepted.
-- Email changes require independent MFA.
-- OTP codes must not appear in application logs.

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

COMMIT;
