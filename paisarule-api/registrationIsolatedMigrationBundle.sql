-- PAISARULE ISOLATED REGISTRATION MIGRATION BUNDLE
-- GENERATED FROM SHA256-GUARDED LOCAL SQL DRAFTS.
--
-- TEST DATABASE ONLY:
-- paisarule_registration_test
--
-- DO NOT EXECUTE AGAINST:
-- FINORA, RAILWAY, PRODUCTION, OR postgres DATABASE.
--
-- IMPORTANT:
-- This bundle is NOT yet PostgreSQL-validated.
-- Review and test it before execution.
--
-- PRODUCTION MIGRATION: HOLD

BEGIN;

DO $paisarule_test_guard$
BEGIN
    IF current_database() <> 'paisarule_registration_test'
       OR current_user <> 'paisarule_test_admin'
       OR current_setting('port') <> '55432'
       OR host(inet_server_addr()) <> '127.0.0.1'
       OR translate(
           current_setting('data_directory'),
           chr(92),
           '/'
       ) <> 'C:/Users/hp/AppData/Local/PAISARULE/isolated-pg17-tests/data'
    THEN
        RAISE EXCEPTION
          'PAISARULE_ISOLATED_TEST_IDENTITY_REQUIRED';
    END IF;
END;
$paisarule_test_guard$;

-- ===== M01 REGISTRATION_INTENT_BASE =====
-- PAISARULE REGISTRATION INTENT AUTH V1
-- LOCAL DESIGN DRAFT ONLY.
-- DO NOT EXECUTE ON PRODUCTION.
--
-- Purpose:
-- Bind OTP operations to a server-issued registration
-- intent and a bearer credential whose raw value is
-- NEVER stored in PostgreSQL.
--
-- All CREATE and ALTER statements below are proposals.
-- Migration order, runtime and concurrency are pending.

CREATE TABLE paisarule_registration_intents (
    registration_intent_id UUID PRIMARY KEY,

    email TEXT NOT NULL,

    -- HMAC-SHA256 of a server-generated high-entropy
    -- registration authorization token.
    -- HMAC secret must stay on the trusted server.
    token_digest CHAR(64) NOT NULL UNIQUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,

    revoked_at TIMESTAMPTZ,
    consumed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pr_intent_normalized_gmail
      CHECK (
        email = lower(btrim(email))
        AND email ~ '^[a-z0-9._%+-]+@gmail[.]com$'
      ),

    CONSTRAINT pr_intent_token_digest_format
      CHECK (token_digest ~ '^[0-9a-f]{64}$'),

    CONSTRAINT pr_intent_expiry_after_creation
      CHECK (expires_at > created_at),

    CONSTRAINT pr_intent_email_scope_unique
      UNIQUE (registration_intent_id, email)
);

CREATE INDEX pr_intent_expiry_idx
ON paisarule_registration_intents (expires_at);

-- V2 OTP schema is a separate unexecuted draft.
-- Apply this FK only after migration ordering review.
--
-- This FK prevents an OTP row from referencing
-- a different email for the same intent.
-- It does NOT prove bearer authorization.
-- ===== END M01 =====

-- ===== M02 OTP_EVENTS_AND_OTP_V2 =====
-- PAISARULE REGISTRATION OTP SCHEMA V2
-- STATUS: DESIGN DRAFT ONLY
-- DO NOT EXECUTE AS PRODUCTION MIGRATION.
--
-- This file is a candidate fresh-install schema.
-- Existing V1 tables are not modified by this file.
-- Do not run both V1 and V2 CREATE TABLE scripts.
--
-- Parent registration-intent persistence and its
-- ownership validation still require implementation.
--
-- CRITICAL SECURITY CONTRACTS:
--
-- 1. Registration intent identifies one application.
-- 2. Challenge identifies the currently issued OTP.
-- 3. Request identifies its email delivery event.
-- 4. New business can use the same verified Gmail
--    with a DIFFERENT registration intent.
-- 5. Same intent cannot replay a verified challenge.
-- 6. Verification must JOIN current delivery event
--    and require delivery_status = 'SENT'.
-- 7. Intent + challenge + email must match atomically.
-- 8. Registration submission must consume verification
--    under the SAME transaction as the registration.
-- 9. All timestamps originate from PostgreSQL.
-- 10. Email/IP rate limits apply across ALL intents.
-- 11. A new intent must not bypass an active Gmail
--     verification failure lock (implementation pending).
-- 12. Email sending happens outside DB transactions.
-- 13. Trusted IP extraction remains pending.
-- 14. No plaintext OTP or password is persisted.
--
-- REQUIRED CREATION ORDER:
-- Rate event table first, OTP table second.

CREATE TABLE paisarule_otp_request_events (
    request_id UUID PRIMARY KEY,
    challenge_id UUID NOT NULL,

    gmail_key CHAR(64) NOT NULL,
    ip_key CHAR(64) NOT NULL,

    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    delivery_status TEXT NOT NULL DEFAULT 'RESERVED',
    delivery_updated_at TIMESTAMPTZ,
    provider_message_id TEXT,

    CONSTRAINT pr_v2_gmail_hash
        CHECK (gmail_key ~ '^[a-f0-9]{64}$'),

    CONSTRAINT pr_v2_ip_hash
        CHECK (ip_key ~ '^[a-f0-9]{64}$'),

    CONSTRAINT pr_v2_delivery_state
        CHECK (
            delivery_status IN (
                'RESERVED',
                'SENT',
                'FAILED'
            )
        ),

    CONSTRAINT pr_v2_delivery_timestamp
        CHECK (
            (
                delivery_status = 'RESERVED'
                AND delivery_updated_at IS NULL
            )
            OR
            (
                delivery_status IN ('SENT', 'FAILED')
                AND delivery_updated_at IS NOT NULL
            )
        ),

    CONSTRAINT pr_v2_request_challenge_unique
        UNIQUE (request_id, challenge_id)
);

CREATE INDEX pr_v2_gmail_time_idx
ON paisarule_otp_request_events
    (gmail_key, requested_at DESC);

CREATE INDEX pr_v2_ip_time_idx
ON paisarule_otp_request_events
    (ip_key, requested_at DESC);

CREATE INDEX pr_v2_pending_delivery_idx
ON paisarule_otp_request_events
    (requested_at)
WHERE delivery_status = 'RESERVED';


CREATE TABLE paisarule_registration_otp (
    registration_intent_id UUID PRIMARY KEY,

    email TEXT NOT NULL,

    challenge_id UUID NOT NULL UNIQUE,
    request_id UUID NOT NULL UNIQUE,

    otp_salt TEXT NOT NULL,
    otp_digest TEXT NOT NULL,

    issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    resend_after TIMESTAMPTZ NOT NULL,

    failed_attempts SMALLINT NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,

    verified_at TIMESTAMPTZ,
    consumed_at TIMESTAMPTZ,

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pr_v2_gmail_format
        CHECK (
            email = LOWER(BTRIM(email))
            AND email ~ '^[a-z0-9._%+-]+@gmail[.]com$'
        ),

    CONSTRAINT pr_v2_otp_salt
        CHECK (otp_salt ~ '^[a-f0-9]{32}$'),

    CONSTRAINT pr_v2_otp_digest
        CHECK (otp_digest ~ '^[a-f0-9]{64}$'),

    CONSTRAINT pr_v2_attempt_range
        CHECK (failed_attempts BETWEEN 0 AND 5),

    CONSTRAINT pr_v2_otp_expiry
        CHECK (
            expires_at =
            issued_at + INTERVAL '10 minutes'
        ),

    CONSTRAINT pr_v2_otp_resend
        CHECK (
            resend_after =
            issued_at + INTERVAL '60 seconds'
        ),

    CONSTRAINT pr_v2_lock_attempts
        CHECK (
            locked_until IS NULL
            OR failed_attempts = 5
        ),

    CONSTRAINT pr_v2_consumption_order
        CHECK (
            consumed_at IS NULL
            OR verified_at IS NOT NULL
        ),

    CONSTRAINT pr_v2_request_challenge_fk
        FOREIGN KEY (request_id, challenge_id)
        REFERENCES paisarule_otp_request_events
            (request_id, challenge_id)
);

CREATE INDEX pr_v2_otp_email_idx
ON paisarule_registration_otp (email);

CREATE INDEX pr_v2_otp_active_idx
ON paisarule_registration_otp
    (expires_at)
WHERE consumed_at IS NULL;


-- VERIFICATION TRANSACTION CONTRACT:
--
-- BEGIN
-- SELECT the matching intent + email + challenge
-- FOR UPDATE.
--
-- JOIN the current event using BOTH request_id
-- and challenge_id.
--
-- Require delivery_status = 'SENT'.
--
-- Reject expired, consumed, already verified or
-- locked challenges.
--
-- Atomically update verified_at on success.
-- COMMIT.
--
-- REGISTRATION SUBMISSION CONTRACT:
--
-- In one transaction, validate that intent,
-- Gmail and challenge belong to the same verified
-- registration.
--
-- Lock the OTP row; ensure consumed_at IS NULL.
-- Insert the registration and mark consumed_at.
-- Both changes must commit together.
--
-- Do not create a new intent based solely on a
-- caller-supplied UUID. Ownership must be bound
-- to a server-issued registration session.
--
-- IMPORTANT:
-- This schema alone does not enforce Gmail-wide
-- failed-attempt locking across multiple intents.
-- A separate server-authoritative lock mechanism
-- is required before any public OTP endpoint.
--
-- SQL COMPATIBILITY, MIGRATION SAFETY, ACTUAL
-- CONCURRENCY AND PROVIDER DELIVERY ARE UNTESTED.
-- ===== END M02 =====

-- ===== M03 GMAIL_SECURITY =====
-- PAISARULE REGISTRATION OTP GMAIL LOCK V1
-- STATUS: LOCAL DESIGN DRAFT ONLY
-- NOT AUTHORIZED FOR PRODUCTION MIGRATION.
--
-- PURPOSE:
-- Enforce FIVE failed OTP attempts across all active
-- registration intents that share one Gmail address.
--
-- Example:
-- Intent A: 3 wrong attempts
-- Intent B: 2 wrong attempts
-- Gmail total: 5 => lock the entire Gmail for 15 min.
--
-- The Gmail key must be HMAC-SHA256 derived using
-- the same server-only rateSecret and normalization
-- contract used by unified issuance.
--
-- Raw Gmail and OTP secrets must not be stored here.
--
-- The lock cannot be bypassed with another intent,
-- browser, device, IP address or challenge ID.
--
-- Production integration of this design is PENDING.

CREATE TABLE paisarule_registration_otp_gmail_security (
    gmail_key CHAR(64) PRIMARY KEY,

    failed_attempts SMALLINT NOT NULL DEFAULT 0,

    locked_until TIMESTAMPTZ,

    last_failure_at TIMESTAMPTZ,

    last_success_at TIMESTAMPTZ,

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pr_gmail_lock_hash_format
        CHECK (gmail_key ~ '^[a-f0-9]{64}$'),

    CONSTRAINT pr_gmail_lock_attempt_range
        CHECK (failed_attempts BETWEEN 0 AND 5),

    CONSTRAINT pr_gmail_lock_requires_five
        CHECK (
            locked_until IS NULL
            OR failed_attempts = 5
        ),

    CONSTRAINT pr_gmail_lock_failure_timestamp
        CHECK (
            failed_attempts = 0
            OR last_failure_at IS NOT NULL
        )
);

CREATE INDEX pr_gmail_lock_expiry_idx
ON paisarule_registration_otp_gmail_security
    (locked_until)
WHERE locked_until IS NOT NULL;


-- REQUIRED SHARED LOCK ORDER:
--
-- 1. BEGIN transaction on one checked-out PG client.
--
-- 2. Acquire per-Gmail transaction advisory lock:
--
--    pg_advisory_xact_lock(927451, hashtext(email))
--
--    email is normalized lowercase Gmail.
--
-- 3. Lock or safely initialize the Gmail security row.
--    SELECT ... FOR UPDATE.
--
-- 4. Read the appropriate OTP challenge row.
--    SELECT ... FOR UPDATE.
--
-- 5. When issuing, acquire Gmail/IP rate-limit
--    advisory locks in the already defined order.
--
-- 6. COMMIT or ROLLBACK.
--
-- Both issuance and verification MUST use the same
-- Gmail advisory lock BEFORE accessing these rows.
--
-- This is needed even when the security row does
-- not yet exist, avoiding insert races.
--
-- Never acquire the Gmail advisory lock after the
-- OTP row lock in another transaction path.


-- ISSUANCE CONTRACT:
--
-- When locked_until > NOW():
--     Reject request as LOCKED.
--
-- When failed_attempts = 5 and lock expired:
--     Permit a new OTP only after normal rate limits.
--     Reset failed_attempts to zero, locked_until NULL.
--     Keep the old OTP challenge invalid.
--
-- When failed_attempts < 5:
--     Creating a different registration intent MUST NOT
--     reset failed_attempts.
--
-- Resend also MUST NOT reset the accumulated
-- Gmail-wide failed-attempt count.
--
-- Rate-limit reservation, challenge replacement and
-- security-state changes share one transaction.
--
-- A new challenge is never issued during an
-- active 15-minute Gmail-wide security lock.


-- VERIFICATION CONTRACT:
--
-- Verify intent ID, Gmail, challenge ID, expiration
-- and delivery_status = 'SENT'.
--
-- Reject expired, consumed, already verified and
-- currently locked challenges.
--
-- Invalid OTP code:
--     Increase Gmail-wide failed_attempts by one.
--     Also update challenge-local failed_attempts
--     without exceeding the five-attempt constraint.
--
-- When Gmail-wide failed_attempts reaches 5:
--     Set locked_until =
--         NOW() + INTERVAL '15 minutes'.
--
-- All intents for the same Gmail are then blocked.
--
-- A correct OTP during an active lock is rejected.
--
-- A correct OTP for an already exhausted challenge
-- must also be rejected.
--
-- After a lock expires, require a NEW challenge.
-- Old challenge IDs cannot be reactivated.
--
-- A successful verification may reset the
-- Gmail-wide failed-attempt counter, but MUST NOT
-- remove any still-active security lock.
--
-- Verification and security-state updates must
-- succeed or fail in the SAME transaction.


-- REGISTRATION CONSUMPTION CONTRACT:
--
-- A successful OTP verification is valid only for
-- its authenticated registration_intent_id.
--
-- Registration submission atomically validates:
--
--     registration_intent_id
--     normalized email
--     challenge_id
--     verified_at IS NOT NULL
--     consumed_at IS NULL
--
-- The matching registration and OTP consumption
-- must commit together.
--
-- One verified challenge cannot create two accounts.
--
-- Changing the registration intent or Gmail requires
-- a new authorized verification flow.


-- ADDITIONAL REQUIREMENTS BEFORE PRODUCTION:
--
-- A. Implement per-Gmail advisory locking in BOTH
--    issuance and verification runtime modules.
--
-- B. Ensure new registration intents are authenticated
--    and issued by the server, not trusted client UUIDs.
--
-- C. Confirm rolling-window request limits still work
--    across Gmail, IP, sessions and registration intents.
--
-- D. Provider delivery must be SENT before verification.
--
-- E. Add PostgreSQL concurrent-transaction tests.
--
-- F. Test lock expiration at exact boundary.
--
-- G. Test cross-intent attempts: 3 + 2 = 5.
--
-- H. Test resend cannot clear failed-attempt counters.
--
-- I. Test registration OTP cannot be replayed.
--
-- J. Review retention, account enumeration and
--    server-authoritative clock behavior.
--
-- K. Review email/intent ownership and abuse controls.
--
-- L. Review provider failure and retry idempotency.
--
-- M. Review lock acquisition order for deadlocks.
--
-- This SQL draft is NOT a complete migration.
-- It provides no triggers and no public API endpoint.
-- ===== END M03 =====

-- ===== M04 OTP_REVOCATION =====
-- PAISARULE OTP REVOCATION ADDENDUM V2
-- STATUS: LOCAL DESIGN ONLY.
-- DO NOT EXECUTE ON RAILWAY.
--
-- This addendum is intended for the V2 draft schema.
-- It is NOT a production migration.
-- No production OTP tables exist at time of design.
--
-- IMPORTANT:
-- The V2 runtime issuance and verification modules
-- must be adapted before this schema can be used.

ALTER TABLE paisarule_registration_otp
ADD COLUMN revoked_at TIMESTAMPTZ;

ALTER TABLE paisarule_registration_otp
ADD CONSTRAINT pr_v2_revocation_time
CHECK (
    revoked_at IS NULL
    OR revoked_at >= issued_at
);

CREATE INDEX pr_v2_otp_revocation_lookup_idx
ON paisarule_registration_otp
    (email, registration_intent_id)
WHERE revoked_at IS NULL
  AND verified_at IS NULL
  AND consumed_at IS NULL;


-- RECOVERY TRANSACTION CONTRACT
--
-- 1. BEGIN on ONE checked-out PostgreSQL client.
--
-- 2. Acquire Gmail advisory transaction lock:
--    pg_advisory_xact_lock(927451, hashtext(email))
--
-- 3. SELECT Gmail security row FOR UPDATE.
--
-- 4. Require failed_attempts = 5,
--    locked_until IS NOT NULL, and
--    locked_until <= NOW().
--
-- 5. Revoke ALL still-unverified active challenges
--    for this normalized Gmail address:
--
-- UPDATE paisarule_registration_otp
-- SET revoked_at = NOW(),
--     updated_at = NOW()
-- WHERE email = $1
--   AND revoked_at IS NULL
--   AND verified_at IS NULL
--   AND consumed_at IS NULL;
--
-- The application must check the update result
-- and reject unexpected database failures.
--
-- 6. Reset the locked Gmail security row:
--
-- UPDATE paisarule_registration_otp_gmail_security
-- SET failed_attempts = 0,
--     locked_until = NULL,
--     updated_at = NOW()
-- WHERE gmail_key = $1
--   AND failed_attempts = 5
--   AND locked_until IS NOT NULL
--   AND locked_until <= NOW()
-- RETURNING gmail_key;
--
-- The update must return exactly one row.
--
-- 7. Check ordinary Gmail/IP rate limits and
--    issue a completely NEW challenge with new
--    request_id, challenge_id, salt and digest.
--
-- 8. COMMIT only after all required writes succeed.
--    Any error must ROLLBACK everything.
--
-- Do not commit the Gmail reset separately from
-- revocation and the fresh OTP issuance.
--
-- IMPORTANT:
-- The current V2 runtime returns
-- RECOVERY_NOT_READY and does NOT perform recovery.
-- That behavior must remain until the complete
-- unified recovery transaction is implemented.
--
-- VERIFICATION REQUIREMENT:
--
-- A verifier must require revoked_at IS NULL
-- together with current registration intent,
-- challenge, email, expiration, failure limits
-- and confirmed delivery_status = 'SENT'.
--
-- Verified or consumed challenges must not be
-- reused or reassigned to a different intent.
--
-- RESEND REQUIREMENT:
--
-- Replacement challenges must invalidate the old
-- challenge and set revoked_at = NULL ONLY on the
-- newly issued challenge, within the same transaction.
--
-- FAIL-CLOSED REQUIREMENT:
--
-- Never use an old challenge after recovery.
-- Never allow a new intent to bypass Gmail lock.
-- Never reset the Gmail counter before old pending
-- challenges have been revoked.
--
-- MIGRATION REQUIREMENTS:
--
-- Review creation order and all named constraints.
-- Execute on an isolated PostgreSQL test database.
-- Test rollback and concurrent transactions.
-- Verify delivery and registration consumption.
-- Explicit authorization is required before
-- any production PostgreSQL migration.
-- ===== END M04 =====

-- ===== M05 OTP_INTENT_FOREIGN_KEY =====
ALTER TABLE paisarule_registration_otp
ADD CONSTRAINT pr_v2_otp_authorized_intent_fk
FOREIGN KEY (registration_intent_id, email)
REFERENCES paisarule_registration_intents
  (registration_intent_id, email)
ON UPDATE RESTRICT
ON DELETE RESTRICT;


-- RUNTIME AUTHORIZATION CONTRACT
--
-- 1. The server generates:
--    a cryptographically random intent UUID
--    and an independent high-entropy bearer token.
--
-- 2. Store ONLY HMAC-SHA256(token) in token_digest.
--    Do not put raw tokens into logs, SQL or URL paths.
--
-- 3. Server resolves and authenticates the token.
--    Never trust registration_intent_id by itself.
--
-- 4. Authorization must use one checked-out
--    PostgreSQL client and a controlled transaction.
--
-- 5. For OTP issuance and verification, keep
--    consistent deadlock-safe lock ordering:
--    Gmail advisory transaction lock,
--    Gmail security row lock,
--    registration intent row FOR UPDATE,
--    then OTP challenge row FOR UPDATE.
--
-- 6. Validate intent UUID + Gmail + token digest
--    and require all of the following:
--    revoked_at IS NULL
--    consumed_at IS NULL
--    expires_at > clock_timestamp()
--
-- 7. The token digest comparison must be scoped
--    to the intended registration intent.
--    No cross-intent token reuse.
--
-- 8. Application must not permit email changes
--    after intent creation. Enforce immutability
--    in runtime and review DB-level enforcement.
--
-- 9. OTP issuance and verification must fail
--    closed if intent authentication fails.
--
-- 10. Final business registration must
--     atomically validate authorized intent,
--     consume VERIFIED OTP exactly once and mark
--     intent consumed in the same business
--     registration transaction.
--
-- 11. A verified OTP is NOT automatically a
--     completed business registration.
--
-- 12. A database FK alone is NOT authentication.
--     This SQL design does NOT implement
--     endpoint authorization or ownership checks.
--
-- 13. Never expose raw bearer tokens, OTP codes,
--     OTP digests or HMAC secrets in API responses
--     except the initial token delivered securely
--     to the intended registration client.
--
-- SECURITY REVIEW PENDING:
-- Token issuance and secure client transport;
-- token expiration policy and renewal policy;
-- immutable email enforcement;
-- session cookie / CSRF rules for website;
-- replay and concurrency tests;
-- provider delivery SENT/FAILED lifecycle;
-- final registration idempotency and consumption;
-- migration on an isolated test PostgreSQL database.
--
-- PRODUCTION MIGRATION: HOLD
-- RAILWAY DEPLOYMENT: HOLD
-- ===== END M05 =====

-- ===== M06 REGISTRATION_APPLICATION =====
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
-- ===== END M06 =====

-- ===== M07 APPLICATION_HARDENING =====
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
-- ===== END M07 =====

COMMIT;
