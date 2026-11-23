-- PAISARULE D388
-- SELF-REGISTRATION DATABASE RULES
--
-- LOCAL DESIGN DRAFT ONLY.
-- DO NOT EXECUTE ON RAILWAY OR PRODUCTION.
--
-- Requires the reviewed registration tables,
-- Business/Branch schema and existing trigger.
--
-- No legacy FINORA tables are modified.
--
-- SELF_REGISTERED is not an Admin approval.
-- It requires verified and consumed OTP/Intent.
--
-- This draft must pass PostgreSQL integration
-- tests and migration review before deployment.

BEGIN;

-- ==================================================
-- 1. APPLICATION STATUS
-- ==================================================

ALTER TABLE public.paisarule_registration_applications
    DROP CONSTRAINT pr_application_status_check;

ALTER TABLE public.paisarule_registration_applications
    ADD CONSTRAINT pr_application_status_check
    CHECK (
        approval_status IN (
            'PENDING',
            'APPROVED',
            'REJECTED',
            'SELF_REGISTERED'
        )
    );

-- ==================================================
-- 2. APPLICATION STATE EVIDENCE
-- ==================================================

ALTER TABLE public.paisarule_registration_applications
    DROP CONSTRAINT pr_application_review_state;

ALTER TABLE public.paisarule_registration_applications
    ADD CONSTRAINT pr_application_review_state
    CHECK (
        (
            approval_status IN (
                'PENDING',
                'SELF_REGISTERED'
            )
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
    );

-- ==================================================
-- 3. REPLACE EXISTING REGISTRATION GUARD
-- ==================================================

CREATE OR REPLACE FUNCTION
public.paisarule_registration_application_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $pr_guard$
BEGIN

    -- Existing immutable registration identity.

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

    -- Existing terminal states remain terminal.
    -- SELF_REGISTERED becomes terminal too.

    IF OLD.approval_status <> 'PENDING' THEN
        RAISE EXCEPTION
            'PAISARULE_REGISTRATION_TERMINAL_STATE';
    END IF;

    IF NEW.approval_status = 'SELF_REGISTERED' THEN

        -- A self-registration is never reviewed
        -- or approved by a fabricated Admin.

        IF NEW.reviewed_by IS NOT NULL
           OR NEW.reviewed_at IS NOT NULL
           OR NEW.decline_reason IS NOT NULL
        THEN
            RAISE EXCEPTION
                'PAISARULE_SELF_REGISTRATION_REVIEW_INVALID';
        END IF;

        -- Registration Intent must be consumed.

        IF NOT EXISTS (
            SELECT 1
            FROM public.paisarule_registration_intents i
            WHERE i.registration_intent_id =
                  NEW.registration_intent_id
              AND i.email = NEW.owner_email
              AND i.consumed_at IS NOT NULL
              AND i.revoked_at IS NULL
        ) THEN
            RAISE EXCEPTION
                'PAISARULE_SELF_REGISTRATION_INTENT_INVALID';
        END IF;

        -- Verified OTP must be consumed.
        -- Delivery evidence must be SENT.

        IF NOT EXISTS (
            SELECT 1
            FROM public.paisarule_registration_otp o
            INNER JOIN public.paisarule_otp_request_events d
                ON d.request_id = o.request_id
               AND d.challenge_id = o.challenge_id
            WHERE o.registration_intent_id =
                  NEW.registration_intent_id
              AND o.email = NEW.owner_email
              AND o.verified_at IS NOT NULL
              AND o.verified_at <= o.expires_at
              AND o.consumed_at IS NOT NULL
              AND o.revoked_at IS NULL
              AND d.delivery_status = 'SENT'
        ) THEN
            RAISE EXCEPTION
                'PAISARULE_SELF_REGISTRATION_OTP_INVALID';
        END IF;

        -- Owner profile and username must exist.

        IF NOT EXISTS (
            SELECT 1
            FROM public.paisarule_registration_application_profiles p
            WHERE p.registration_intent_id =
                  NEW.registration_intent_id
        ) THEN
            RAISE EXCEPTION
                'PAISARULE_SELF_REGISTRATION_PROFILE_MISSING';
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM public.paisarule_owner_username_reservations u
            WHERE u.registration_intent_id =
                  NEW.registration_intent_id
              AND u.reservation_status = 'PENDING'
        ) THEN
            RAISE EXCEPTION
                'PAISARULE_SELF_REGISTRATION_USERNAME_INVALID';
        END IF;

        -- Business/Branch must exist but remain
        -- LOCKED until subscription entitlement.

        IF NOT EXISTS (
            SELECT 1
            FROM public.paisarule_businesses b
            INNER JOIN public.paisarule_branches br
                ON br.business_id = b.business_id
               AND br.registration_intent_id =
                   b.registration_intent_id
            WHERE b.registration_intent_id =
                  NEW.registration_intent_id
              AND b.business_id = NEW.business_id
              AND br.branch_id = NEW.branch_id
              AND b.access_status = 'LOCKED'
              AND br.access_status = 'LOCKED'
        ) THEN
            RAISE EXCEPTION
                'PAISARULE_SELF_REGISTRATION_BUSINESS_INVALID';
        END IF;

    ELSIF NEW.approval_status IN (
        'APPROVED',
        'REJECTED'
    ) THEN

        -- Preserve existing Admin Review evidence.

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

    ELSE
        RAISE EXCEPTION
            'PAISARULE_INVALID_APPROVAL_TRANSITION';
    END IF;

    NEW.updated_at := clock_timestamp();

    RETURN NEW;
END;
$pr_guard$;

-- Existing trigger remains attached to the
-- same function name; no duplicate trigger.

COMMIT;