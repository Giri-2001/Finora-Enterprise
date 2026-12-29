-- PAISARULE TASK1 WEBSITE
-- Customer notification consent OTP only.
-- Candidate schema: do not execute against production.
-- Application role grants require separate approval
-- after exact original role authority is established.

BEGIN;

CREATE TABLE public.paisarule_customer_notification_otp_t1 (
    owner_id uuid NOT NULL,
    business_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    customer_id text NOT NULL,

    state jsonb,
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),

    PRIMARY KEY (
        owner_id,
        business_id,
        branch_id,
        customer_id
    ),

    CHECK (
        customer_id ~ '^PAISA-CUS-[0-9]{6}$'
        AND customer_id <> 'PAISA-CUS-000000'
    ),

    CHECK (
        state IS NULL OR (
            jsonb_typeof(state) = 'object'
            AND state ? 'subject'
            AND state ? 'email'
            AND state ? 'challengeId'
            AND state ? 'issuedAt'
            AND state ? 'expiresAt'
            AND state ? 'status'
            AND state ? 'digest'
            AND state ? 'sendCount'
            AND state ? 'failedAttempts'
            AND state ? 'windowStart'
            AND state ? 'consentVersion'

            AND (
                state - ARRAY[
                    'subject',
                    'email',
                    'challengeId',
                    'issuedAt',
                    'expiresAt',
                    'status',
                    'digest',
                    'sendCount',
                    'failedAttempts',
                    'windowStart',
                    'consentVersion',
                    'consumedAt'
                ]
            ) = '{}'::jsonb

            AND state->>'status' IN (
                'PENDING_DELIVERY',
                'ACTIVE',
                'FAILED',
                'EXPIRED',
                'LOCKED',
                'CONSUMED'
            )

            AND state->>'challengeId' ~ '^[a-f0-9]{32}$'

            AND (state->>'expiresAt')::bigint -
                (state->>'issuedAt')::bigint = 600000

            AND (state->>'sendCount')::integer BETWEEN 1 AND 5

            AND (state->>'failedAttempts')::integer BETWEEN 0 AND 5

            AND (
                CASE
                    WHEN state->>'status' IN (
                        'PENDING_DELIVERY',
                        'ACTIVE'
                    )
                    THEN COALESCE(
                        state->>'digest' ~ '^[a-f0-9]{64}$',
                        false
                    )
                    ELSE state->'digest' = 'null'::jsonb
                END
            )

            AND state->>'consentVersion' =
                'CUSTOMER_NOTIFICATION_CONSENT_V1'

            AND (state->>'subject')::jsonb =
                jsonb_build_array(
                    owner_id::text,
                    business_id::text,
                    branch_id::text,
                    customer_id
                )
        )
    )
);

CREATE TABLE public.paisarule_customer_notification_consent_t1 (
    owner_id uuid NOT NULL,
    business_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    customer_id text NOT NULL,

    challenge_id text NOT NULL,
    verified_email text NOT NULL,

    consent_version text NOT NULL,
    verified_at timestamptz NOT NULL,

    actor_owner_id uuid NOT NULL,

    PRIMARY KEY (
        owner_id,
        business_id,
        branch_id,
        customer_id,
        challenge_id
    ),

    CHECK (
        challenge_id ~ '^[a-f0-9]{32}$'
    ),

    CHECK (
        actor_owner_id = owner_id
    ),

    CHECK (
        consent_version =
            'CUSTOMER_NOTIFICATION_CONSENT_V1'
    )
);

REVOKE ALL
ON public.paisarule_customer_notification_otp_t1
FROM PUBLIC;

REVOKE ALL
ON public.paisarule_customer_notification_consent_t1
FROM PUBLIC;

ALTER TABLE public.paisarule_customer_notification_otp_t1
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.paisarule_customer_notification_otp_t1
    FORCE ROW LEVEL SECURITY;

ALTER TABLE public.paisarule_customer_notification_consent_t1
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.paisarule_customer_notification_consent_t1
    FORCE ROW LEVEL SECURITY;

CREATE POLICY t1_otp_read
ON public.paisarule_customer_notification_otp_t1
FOR SELECT
USING (
    owner_id::text = current_setting('paisarule.owner_id',true)
    AND business_id::text = current_setting('paisarule.business_id',true)
    AND branch_id::text = current_setting('paisarule.branch_id',true)
);

CREATE POLICY t1_otp_insert
ON public.paisarule_customer_notification_otp_t1
FOR INSERT
WITH CHECK (
    owner_id::text = current_setting('paisarule.owner_id',true)
    AND business_id::text = current_setting('paisarule.business_id',true)
    AND branch_id::text = current_setting('paisarule.branch_id',true)
);

CREATE POLICY t1_otp_update
ON public.paisarule_customer_notification_otp_t1
FOR UPDATE
USING (
    owner_id::text = current_setting('paisarule.owner_id',true)
    AND business_id::text = current_setting('paisarule.business_id',true)
    AND branch_id::text = current_setting('paisarule.branch_id',true)
)
WITH CHECK (
    owner_id::text = current_setting('paisarule.owner_id',true)
    AND business_id::text = current_setting('paisarule.business_id',true)
    AND branch_id::text = current_setting('paisarule.branch_id',true)
);

CREATE POLICY t1_consent_read
ON public.paisarule_customer_notification_consent_t1
FOR SELECT
USING (
    owner_id::text = current_setting('paisarule.owner_id',true)
    AND business_id::text = current_setting('paisarule.business_id',true)
    AND branch_id::text = current_setting('paisarule.branch_id',true)
);

CREATE POLICY t1_consent_insert
ON public.paisarule_customer_notification_consent_t1
FOR INSERT
WITH CHECK (
    owner_id::text = current_setting('paisarule.owner_id',true)
    AND business_id::text = current_setting('paisarule.business_id',true)
    AND branch_id::text = current_setting('paisarule.branch_id',true)
    AND actor_owner_id = owner_id
);

-- No permission grants to unidentified application roles.
-- No consent UPDATE or DELETE policy.
-- No modifications to existing tables in this candidate.

COMMIT;