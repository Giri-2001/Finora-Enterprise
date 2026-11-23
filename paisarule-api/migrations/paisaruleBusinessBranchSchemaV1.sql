-- PAISARULE D384
-- NEW BUSINESS / BRANCH SCHEMA DESIGN
--
-- REVIEW DRAFT ONLY.
-- DO NOT EXECUTE ON PRODUCTION.
-- NOT YET POSTGRESQL INTEGRATION TESTED.
--
-- Depends on:
-- public.paisarule_registration_applications
-- public.paisarule_registration_application_profiles
--
-- LOCKED means no business-data access.
-- ACTIVE must only be granted by an independently
-- verified subscription/entitlement service.

BEGIN;

CREATE TABLE public.paisarule_businesses (
    business_id UUID PRIMARY KEY,

    registration_intent_id UUID NOT NULL UNIQUE
        REFERENCES public.paisarule_registration_applications
        (registration_intent_id)
        ON DELETE RESTRICT,

    access_status TEXT NOT NULL DEFAULT 'LOCKED'
        CHECK (access_status IN ('LOCKED', 'ACTIVE')),

    created_at TIMESTAMPTZ NOT NULL
        DEFAULT clock_timestamp(),

    updated_at TIMESTAMPTZ NOT NULL
        DEFAULT clock_timestamp(),

    CONSTRAINT pr_business_registration_identity
        UNIQUE (business_id, registration_intent_id)
);

CREATE TABLE public.paisarule_branches (
    branch_id UUID PRIMARY KEY,

    business_id UUID NOT NULL,

    registration_intent_id UUID NOT NULL UNIQUE,

    access_status TEXT NOT NULL DEFAULT 'LOCKED'
        CHECK (access_status IN ('LOCKED', 'ACTIVE')),

    created_at TIMESTAMPTZ NOT NULL
        DEFAULT clock_timestamp(),

    updated_at TIMESTAMPTZ NOT NULL
        DEFAULT clock_timestamp(),

    CONSTRAINT pr_branch_business_identity
        FOREIGN KEY (business_id, registration_intent_id)
        REFERENCES public.paisarule_businesses
        (business_id, registration_intent_id)
        ON DELETE RESTRICT,

    CONSTRAINT pr_branch_registration_identity
        FOREIGN KEY (registration_intent_id)
        REFERENCES public.paisarule_registration_applications
        (registration_intent_id)
        ON DELETE RESTRICT
);

CREATE INDEX pr_branches_business_lookup
    ON public.paisarule_branches (business_id);

COMMIT;