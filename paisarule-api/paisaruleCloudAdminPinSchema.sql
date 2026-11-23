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