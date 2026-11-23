-- PAISARULE TASK 2-R3-E4-E4-F
-- BUSINESS REGISTRATION SCHEMA HARDENING V1
--
-- LOCAL DESIGN DRAFT ONLY.
-- DO NOT EXECUTE ON PRODUCTION POSTGRESQL.
--
-- DEPENDENCY:
-- registrationBusinessSchemaDraft.sql
--
-- SECURITY BOUNDARY:
-- This trigger enforces row lifecycle rules.
-- It does NOT authenticate an administrator.
--
-- Production deployment requires:
-- authenticated Admin authorization,
-- restricted database privileges,
-- migration ordering review,
-- isolated PostgreSQL regression tests,
-- and explicit deployment authorization.


-- ==================================================
-- SECTION 1: IMMUTABLE IDENTITY + STATE TRANSITIONS
-- ==================================================

CREATE OR REPLACE FUNCTION
paisarule_registration_application_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $pr_guard$
BEGIN

    -- Server-issued registration identity
    -- cannot be changed after first INSERT.

    IF NEW.registration_intent_id IS DISTINCT FROM
       OLD.registration_intent_id
       OR NEW.business_id IS DISTINCT FROM
          OLD.business_id
       OR NEW.branch_id IS DISTINCT FROM
          OLD.branch_id
       OR NEW.owner_email IS DISTINCT FROM
          OLD.owner_email
       OR NEW.submitted_at IS DISTINCT FROM
          OLD.submitted_at
       OR NEW.review_due_at IS DISTINCT FROM
          OLD.review_due_at
       OR NEW.created_at IS DISTINCT FROM
          OLD.created_at
    THEN
        RAISE EXCEPTION
          'PAISARULE_REGISTRATION_IDENTITY_IMMUTABLE';
    END IF;

    -- Only pending applications may transition.
    -- APPROVED and REJECTED are terminal states.

    IF OLD.approval_status <> 'PENDING' THEN
        RAISE EXCEPTION
          'PAISARULE_REGISTRATION_TERMINAL_STATE';
    END IF;

    IF NEW.approval_status NOT IN (
        'APPROVED',
        'REJECTED'
    ) THEN
        RAISE EXCEPTION
          'PAISARULE_INVALID_APPROVAL_TRANSITION';
    END IF;

    -- A final decision must contain a reviewer
    -- and a server-recorded review timestamp.

    IF NEW.reviewed_by IS NULL
       OR btrim(NEW.reviewed_by) = ''
       OR NEW.reviewed_at IS NULL
    THEN
        RAISE EXCEPTION
          'PAISARULE_REVIEW_EVIDENCE_REQUIRED';
    END IF;

    IF NEW.reviewed_at < OLD.submitted_at THEN
        RAISE EXCEPTION
          'PAISARULE_REVIEW_TIME_INVALID';
    END IF;

    IF NEW.approval_status = 'APPROVED'
       AND NEW.decline_reason IS NOT NULL
    THEN
        RAISE EXCEPTION
          'PAISARULE_APPROVAL_CANNOT_HAVE_DECLINE_REASON';
    END IF;

    IF NEW.approval_status = 'REJECTED'
       AND (
           NEW.decline_reason IS NULL
           OR length(btrim(NEW.decline_reason)) = 0
       )
    THEN
        RAISE EXCEPTION
          'PAISARULE_DECLINE_REASON_REQUIRED';
    END IF;

    -- Approval fields are provided by a trusted
    -- administrative service. DB privileges and
    -- reviewer authentication remain mandatory.
    -- This trigger alone does not prove reviewer
    -- identity or validate reviewer authority.

    NEW.updated_at := clock_timestamp();

    RETURN NEW;
END;
$pr_guard$;


-- ==================================================
-- SECTION 2: INSTALL TRIGGER AFTER BASE TABLE
-- ==================================================

CREATE TRIGGER pr_registration_application_guard
BEFORE UPDATE
ON paisarule_registration_applications
FOR EACH ROW
EXECUTE FUNCTION
paisarule_registration_application_guard();


-- ==================================================
-- SECTION 3: CONSISTENT SUBMISSION TIMESTAMP
-- ==================================================

-- DESIGN EXAMPLE ONLY.
-- This example deliberately omits OTP/Intent
-- consumption. It MUST NOT be used as a standalone
-- public registration INSERT.
--
-- Final Save service must:
-- BEGIN
-- Lock Gmail security
-- Authorize and lock Registration Intent
-- Lock exact verified OTP
-- Insert Application
-- Consume OTP and Intent
-- COMMIT
--
-- Each conditional write must return exactly
-- one row; otherwise ROLLBACK everything.
--
-- Capture a single PostgreSQL timestamp and
-- reuse it for submitted_at/review_due_at.
--
-- WITH submission_clock AS (
--   SELECT clock_timestamp() AS submitted_time
-- )
-- INSERT INTO paisarule_registration_applications (
--   registration_intent_id,
--   owner_email,
--   business_id,
--   branch_id,
--   approval_status,
--   submitted_at,
--   review_due_at
-- )
-- SELECT
--   $1,
--   $2,
--   $3,
--   $4,
--   'PENDING',
--   submitted_time,
--   submitted_time + INTERVAL '24 hours'
-- FROM submission_clock
-- RETURNING registration_intent_id;


-- ==================================================
-- SECTION 4: APPROVAL AUTHORITY CONTRACT
-- ==================================================

-- Production API must verify:
--
-- 1. Authenticated PAISARULE Admin identity.
-- 2. Explicit approval/rejection permission.
-- 3. Server-issued reviewer identity.
-- 4. Application must currently be PENDING.
-- 5. Review decision and provisioning must
--    commit in a controlled transaction.
--
-- For APPROVED:
-- Create authoritative Business and Branch
-- records in the SAME approval transaction.
-- On provisioning failure, ROLLBACK approval.
--
-- For REJECTED:
-- Keep application and audit evidence.
-- Never create active Business/Branch.
--
-- Disallow direct UPDATE privileges for
-- untrusted Owner/public API roles.
--
-- Restrict trigger-function replacement
-- and table ownership to migration authority.
--
-- Trigger cannot protect against privileged
-- actors who can disable or replace it.
-- Database roles, permissions and migration
-- controls must be reviewed separately.


-- ==================================================
-- SECTION 5: REMAINING SECURITY DEPENDENCIES
-- ==================================================

-- PENDING:
-- Email immutability on Intent itself.
-- Registration submission service.
-- OTP + Intent atomic consumption.
-- Business and Branch authoritative tables.
-- Approval provisioning service.
-- Reviewer authentication/authorization.
-- Role/GRANT permissions and audit history.
-- Concurrent PostgreSQL integration tests.
-- Production migration review.
--
-- An application with PENDING or REJECTED status
-- must NEVER activate an Owner business session.
--
-- Schema draft is NOT proof of runtime safety.
--
-- PRODUCTION MIGRATION: HOLD
-- RAILWAY DEPLOY: HOLD
-- DATABASE WRITES: NONE