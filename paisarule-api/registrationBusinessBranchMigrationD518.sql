-- PAISARULE D518-R47
-- ISOLATED MIGRATION CANDIDATE - NOT PRODUCTION APPROVED
--
-- Purpose:
-- Registration-created Business and Branch identities only.
--
-- Prerequisites:
-- 1. paisarule_registration_intents exists.
-- 2. paisarule_registration_applications exists.
-- 3. paisarule_registration_application_profiles exists.
-- 4. Existing Railway schema/name conflicts reviewed.
--
-- Do not execute against production or test PostgreSQL
-- until migration review and explicit authorization.
--
-- No legacy Owner, Loan, Collection or Wallet modifications.

BEGIN;

CREATE TABLE public.paisarule_businesses (
    business_id UUID PRIMARY KEY,

    registration_intent_id UUID NOT NULL UNIQUE,

    access_status TEXT NOT NULL DEFAULT 'LOCKED',

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pr_business_registration_fk
      FOREIGN KEY (registration_intent_id)
      REFERENCES public.paisarule_registration_applications
        (registration_intent_id)
      ON UPDATE RESTRICT
      ON DELETE RESTRICT,

    CONSTRAINT pr_business_access_status_check
      CHECK (access_status IN ('LOCKED', 'ACTIVE')),

    CONSTRAINT pr_business_identity_pair_unique
      UNIQUE (business_id, registration_intent_id)
);

CREATE TABLE public.paisarule_branches (
    branch_id UUID PRIMARY KEY,

    business_id UUID NOT NULL,

    registration_intent_id UUID NOT NULL UNIQUE,

    access_status TEXT NOT NULL DEFAULT 'LOCKED',

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pr_branch_business_fk
      FOREIGN KEY (business_id, registration_intent_id)
      REFERENCES public.paisarule_businesses
        (business_id, registration_intent_id)
      ON UPDATE RESTRICT
      ON DELETE RESTRICT,

    CONSTRAINT pr_branch_registration_fk
      FOREIGN KEY (registration_intent_id)
      REFERENCES public.paisarule_registration_applications
        (registration_intent_id)
      ON UPDATE RESTRICT
      ON DELETE RESTRICT,

    CONSTRAINT pr_branch_access_status_check
      CHECK (access_status IN ('LOCKED', 'ACTIVE'))
);

CREATE INDEX pr_branch_business_idx
ON public.paisarule_branches (business_id);

COMMIT;

-- RELEASE HOLD:
-- 1. Verify production table names and existing rows.
-- 2. Verify approval and activation status contracts.
-- 3. Verify registration IDs agree with application IDs.
-- 4. Verify username registry migration and legacy owners.
-- 5. Execute only in authorized isolated PostgreSQL first.
-- 6. No Railway production migration without approval.
