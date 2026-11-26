-- PAISARULE D518-R29
-- STAGING MIGRATION CANDIDATE - NOT PRODUCTION APPROVED
--
-- Prerequisite:
-- paisarule_registration_applications must already exist.
--
-- Requires disposable PostgreSQL integration testing.
-- Global username uniqueness across active Owners/Branches
-- must be verified before production activation.
--
-- Do not execute against Railway without explicit approval.

BEGIN;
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

COMMIT;
