-- PAISARULE USERNAME RESERVATION V1
-- LOCAL DESIGN DRAFT ONLY.
-- DO NOT EXECUTE ON PRODUCTION.
-- DO NOT EXECUTE ON TEST POSTGRESQL YET.
--
-- Purpose:
-- Globally unique Owner usernames across branches.
--
-- Important:
-- Username availability is only informational.
-- The final registration transaction must insert
-- the reservation atomically.
--
-- No password, password hash, customer records,
-- loan data, collection data or E2EE keys.

CREATE TABLE paisarule_owner_username_reservations (
    username TEXT PRIMARY KEY,

    registration_intent_id UUID NOT NULL UNIQUE,

    reservation_status TEXT NOT NULL
        DEFAULT 'PENDING',

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pr_username_format
      CHECK (
        username ~ '^[a-z][a-z0-9._]{3,23}$'
      ),

    CONSTRAINT pr_username_status
      CHECK (
        reservation_status IN (
          'PENDING',
          'ACTIVE',
          'CANCELLED'
        )
      ),

    CONSTRAINT pr_username_reservation_intent_fk
      FOREIGN KEY (registration_intent_id)
      REFERENCES paisarule_registration_intents
        (registration_intent_id)
      ON UPDATE RESTRICT
      ON DELETE RESTRICT
);

CREATE INDEX pr_username_reservation_status_idx
ON paisarule_owner_username_reservations
    (reservation_status);

-- RESERVED USERNAME POLICY:
--
-- Application-level reserved names include:
-- admin, root, support, system, paisarule,
-- billing, security and related service names.
--
-- Server validation must run before INSERT.
-- A future DB-level reserved-name policy should
-- be reviewed before production migration.

-- FINAL REGISTRATION TRANSACTION CONTRACT:
--
-- 1. Authenticate Registration Intent.
--
-- 2. Verify Gmail OTP eligibility.
--
-- 3. Validate and normalize username.
--
-- 4. Insert username reservation using the
--    SAME PostgreSQL transaction as Final Save.
--
-- 5. The PRIMARY KEY(username) prevents duplicates
--    even under concurrent Final Save requests.
--
-- 6. Insert Registration Application as PENDING.
--
-- 7. Consume OTP and Intent exactly once.
--
-- 8. COMMIT all changes together.
--
-- 9. Any failure must ROLLBACK everything,
--    including username reservation.
--
-- 10. PostgreSQL unique violation SQLSTATE 23505
--     must be translated to a safe public error.
--
-- Availability checks MUST NOT reserve usernames.
--
-- SECURITY:
-- A client-supplied username is not an authenticated
-- Owner identity. Only the authenticated server
-- can establish account ownership.
--
-- CANCELLED POLICY:
-- A cancelled record retains its username.
-- Reuse or release is NOT implemented.
-- This prevents accidental reassignment.
--
-- ACCOUNT ACTIVATION:
-- Approval and verified first-login password
-- setup require a separate server workflow.
-- An application being PENDING does not grant
-- Reception or business-data access.
--
-- PRIVACY:
-- This is identity metadata only.
-- Control Center must not query Owner business
-- payload tables or encryption keys.
--
-- REVIEW REQUIRED:
-- 1. Registration Intent FK deployment order.
-- 2. Atomic Final Save SQL integration.
-- 3. Username lifecycle and cancellation policy.
-- 4. Account provisioning and password setup.
-- 5. PostgreSQL race-condition tests.
-- 6. Role privileges and search_path controls.
--
-- PRODUCTION MIGRATION: HOLD.
-- RAILWAY DEPLOYMENT: HOLD.