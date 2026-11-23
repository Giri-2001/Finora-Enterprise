-- PAISARULE TASK 2-R3-E4-E4-D
-- CLOUD BUSINESS REGISTRATION DESIGN V1
--
-- LOCAL DESIGN DRAFT ONLY.
-- NOT AUTHORIZED FOR DATABASE EXECUTION.
--
-- Existing authoritative design inputs:
--   paisarule_registration_intents
--   paisarule_registration_otp
--
-- DO NOT REUSE FINORA BUSINESS TABLES.
-- DO NOT EXECUTE AS A PRODUCTION MIGRATION.
--
-- This draft introduces an APPLICATION record.
-- It does NOT activate a Business or Branch.
--
-- Server-generated IDs are reserved on submission.
-- Actual Business/Branch creation occurs only
-- after an independently authorized approval.
--
-- The API must generate IDs using crypto.randomUUID().
-- Never trust client-submitted Business/Branch IDs.

CREATE TABLE paisarule_registration_applications (
    registration_intent_id UUID PRIMARY KEY,

    owner_email TEXT NOT NULL,

    -- Server-generated and reserved once.
    business_id UUID NOT NULL UNIQUE,
    branch_id UUID NOT NULL UNIQUE,

    approval_status TEXT NOT NULL DEFAULT 'PENDING',

    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Application must set a review target
    -- based on submitted_at + INTERVAL '24 hours'.
    review_due_at TIMESTAMPTZ NOT NULL,

    reviewed_at TIMESTAMPTZ,
    reviewed_by TEXT,
    decline_reason TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pr_application_intent_email_fk
      FOREIGN KEY (
        registration_intent_id,
        owner_email
      )
      REFERENCES paisarule_registration_intents (
        registration_intent_id,
        email
      )
      ON UPDATE RESTRICT
      ON DELETE RESTRICT,

    CONSTRAINT pr_application_normalized_gmail
      CHECK (
        owner_email = lower(btrim(owner_email))
        AND owner_email ~
          '^[a-z0-9._%+-]+@gmail[.]com$'
      ),

    CONSTRAINT pr_application_status_check
      CHECK (
        approval_status IN (
          'PENDING',
          'APPROVED',
          'REJECTED'
        )
      ),

    CONSTRAINT pr_application_review_deadline
      CHECK (
        review_due_at =
          submitted_at + INTERVAL '24 hours'
      ),

    CONSTRAINT pr_application_review_state
      CHECK (
        (
          approval_status = 'PENDING'
          AND reviewed_at IS NULL
          AND reviewed_by IS NULL
          AND decline_reason IS NULL
        )
        OR
        (
          approval_status = 'APPROVED'
          AND reviewed_at IS NOT NULL
          AND reviewed_by IS NOT NULL
          AND decline_reason IS NULL
        )
        OR
        (
          approval_status = 'REJECTED'
          AND reviewed_at IS NOT NULL
          AND reviewed_by IS NOT NULL
          AND decline_reason IS NOT NULL
        )
      )
);

CREATE INDEX pr_application_pending_review_idx
ON paisarule_registration_applications (
    approval_status,
    review_due_at
);

CREATE INDEX pr_application_owner_email_idx
ON paisarule_registration_applications (
    owner_email
);

-- BUSINESS REGISTRATION SUBMISSION CONTRACT
--
-- 01. Caller must prove possession of the
--     authorized Registration Intent bearer token.
--
-- 02. Lock ordering:
--     BEGIN
--     Gmail advisory transaction lock
--     Gmail security row FOR UPDATE
--     Registration Intent row FOR UPDATE
--     OTP challenge row FOR UPDATE
--
-- 03. Require:
--     Intent active, unrevoked and unconsumed.
--     OTP delivered SENT.
--     OTP verified_at IS NOT NULL.
--     OTP consumed_at IS NULL.
--     OTP revoked_at IS NULL.
--
-- 04. Server generates the business_id and
--     branch_id with crypto.randomUUID().
--
-- 05. Business/Branch IDs are created exactly
--     once per registration_intent_id.
--
-- 06. In ONE PostgreSQL transaction:
--     INSERT application with PENDING status.
--     UPDATE OTP consumed_at conditionally.
--     UPDATE Intent consumed_at conditionally.
--     Validate all affected row counts.
--     COMMIT only after all steps succeed.
--
-- 07. Business identity and Branch activation
--     must NOT be created by submission alone.
--
-- 08. If any operation fails, ROLLBACK the
--     application and both consumption updates.
--
-- 09. Concurrent submissions for one intent
--     must never create multiple applications.
--     PRIMARY KEY registration_intent_id
--     provides the database uniqueness boundary.
--
-- 10. A replay may return an existing sanitized
--     application status ONLY after appropriate
--     authorization and scope validation.
--     This idempotent-read policy needs a
--     separately reviewed implementation.
--
-- 11. Registration creates PENDING status only.
--     No auto-approval after 24 hours.
--     The deadline is an approval review target.
--
-- 12. Approval requires a separately authenticated
--     and authorized PAISARULE administrative
--     operation with auditable reviewer identity.
--
-- 13. Approval must atomically transition
--     PENDING -> APPROVED and provision the
--     corresponding authoritative Business and
--     Branch records in future reviewed tables.
--
-- 14. Rejection must transition
--     PENDING -> REJECTED and preserve audit data.
--     Rejection never deletes application history.
--
-- 15. A PENDING or REJECTED application must not
--     grant Owner Business access or active session.
--
-- 16. Business/Branch identity values must not
--     change after application submission.
--     Database-level immutability enforcement
--     is required before production deployment.
--
-- 17. Review status transition permissions and
--     irreversible-state enforcement are pending.
--     CHECK constraints alone are insufficient.
--
-- 18. A Gmail address is NOT globally UNIQUE
--     in this draft. Whether one Owner may
--     register multiple businesses requires
--     a separate business-policy decision.
--
-- 19. Password storage, profile data, business
--     contacts, subscription activation and
--     approval audit tables are NOT yet defined.
--
-- 20. Never store OTP plaintext, bearer tokens,
--     secrets or registration passwords here.
--
-- 21. Return sanitized application identifiers
--     and status only. No secret fields.
--
-- IMPLEMENTATION HOLD POINTS
--
-- Application insert service not implemented.
-- OTP single-use consumption not implemented.
-- Approval workflow not implemented.
-- Business table not yet defined.
-- Branch table not yet defined.
-- Owner account schema not yet defined.
-- Business/Branch ID immutability not enforced.
-- Email immutability not enforced at DB level.
-- Real PostgreSQL concurrency not tested.
-- V2 registration migrations not executed.
-- Public registration route not deployed.
--
-- PRODUCTION MIGRATION: HOLD
-- RAILWAY DEPLOY: HOLD
-- BUSINESS DATA WRITES: NONE