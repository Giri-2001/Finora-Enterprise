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