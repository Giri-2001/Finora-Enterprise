-- PAISARULE C5-T1-R13
-- STATUS: DESIGN DRAFT ONLY
-- DO NOT EXECUTE ON PRODUCTION.
--
-- Apply only after isolated migration and integration tests.
-- Parent table:
-- paisarule_registration_applications
--
-- Every new registration submission must INSERT both
-- application and profile in ONE PostgreSQL transaction.
-- A partial application/profile pair is not acceptable.
--
-- No owner password, OTP code, bearer token, or
-- authentication secret is stored here.
--
-- IMPORTANT:
-- UNIQUE(username) below protects this profile table.
-- Global uniqueness across active Owners/Branches must
-- be enforced through a shared authoritative username
-- registry before live registration is enabled.

CREATE TABLE paisarule_registration_application_profiles (
    registration_intent_id UUID PRIMARY KEY,

    business_name TEXT NOT NULL,
    branch_area TEXT NOT NULL,
    owner_name TEXT NOT NULL,
    whatsapp TEXT NOT NULL,
    username TEXT NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pr_profile_application_fk
      FOREIGN KEY (registration_intent_id)
      REFERENCES paisarule_registration_applications (
        registration_intent_id
      )
      ON UPDATE RESTRICT
      ON DELETE RESTRICT,

    CONSTRAINT pr_profile_business_name_check
      CHECK (
        length(btrim(business_name)) BETWEEN 2 AND 100
        AND business_name = btrim(business_name)
        AND business_name !~ '[[:cntrl:]<>]'
      ),

    CONSTRAINT pr_profile_branch_area_check
      CHECK (
        length(btrim(branch_area)) BETWEEN 2 AND 80
        AND branch_area = btrim(branch_area)
        AND branch_area !~ '[[:cntrl:]<>]'
      ),

    CONSTRAINT pr_profile_owner_name_check
      CHECK (
        length(btrim(owner_name)) BETWEEN 2 AND 100
        AND owner_name = btrim(owner_name)
        AND owner_name !~ '[[:cntrl:]<>]'
      ),

    CONSTRAINT pr_profile_whatsapp_check
      CHECK (
        whatsapp ~ '^[6-9][0-9]{9}$'
      ),

    CONSTRAINT pr_profile_username_check
      CHECK (
        length(username) BETWEEN 4 AND 24
        AND username ~ '^[a-z][a-z0-9._]*$'
      ),

    CONSTRAINT pr_profile_username_unique
      UNIQUE (username),

    CONSTRAINT pr_profile_timestamp_check
      CHECK (updated_at >= created_at)
);

CREATE INDEX pr_profile_whatsapp_idx
ON paisarule_registration_application_profiles (
    whatsapp
);

-- REVIEW AND ACTIVATION SAFETY REQUIREMENTS
--
-- 1. Admin approval must require a complete profile.
-- 2. Username uniqueness must include active Owner accounts.
-- 3. Review reads must join application and profile.
-- 4. Application and profile INSERTs share one transaction.
-- 5. Username conflict rolls back the complete submission.
-- 6. No credentials or passwords are returned to admins.
-- 7. Production migrations need separate authorization.
-- 8. No automatic activation on application submission.