-- PAISARULE D125
-- MIGRATION PREVIEW ONLY.
-- DO NOT EXECUTE WITHOUT EXPLICIT AUTHORIZATION.
-- Does not alter existing Owner, Loan or Collection tables.

BEGIN;

CREATE TABLE IF NOT EXISTS paisarule_admin_auth_rate_limit (
    action TEXT NOT NULL
      CHECK (action IN ('OTP_SEND', 'OTP_VERIFY')),
    window_id BIGINT NOT NULL,
    attempts INTEGER NOT NULL
      CHECK (attempts >= 1),
    PRIMARY KEY (action, window_id)
);

COMMIT;

-- Optional maintenance after operational approval:
-- Remove expired fixed-window counters periodically,
-- keeping an appropriate audit/operational retention period.