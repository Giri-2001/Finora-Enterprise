BEGIN;

ALTER POLICY t1_otp_read
ON public.paisarule_customer_notification_otp_t1
TO paisarule_api_runtime;

ALTER POLICY t1_otp_insert
ON public.paisarule_customer_notification_otp_t1
TO paisarule_api_runtime;

ALTER POLICY t1_otp_update
ON public.paisarule_customer_notification_otp_t1
TO paisarule_api_runtime;

ALTER POLICY t1_consent_read
ON public.paisarule_customer_notification_consent_t1
TO paisarule_api_runtime;

ALTER POLICY t1_consent_insert
ON public.paisarule_customer_notification_consent_t1
TO paisarule_api_runtime;

ALTER TABLE public.paisarule_customer_notification_otp_t1
ADD CONSTRAINT t1_otp_required_scalar_types
CHECK ((
    state IS NULL OR (
        jsonb_typeof(state->'subject') = 'string'
        AND jsonb_typeof(state->'email') = 'string'
        AND jsonb_typeof(state->'challengeId') = 'string'
        AND jsonb_typeof(state->'issuedAt') = 'number'
        AND jsonb_typeof(state->'expiresAt') = 'number'
        AND jsonb_typeof(state->'windowStart') = 'number'
        AND jsonb_typeof(state->'sendCount') = 'number'
        AND jsonb_typeof(state->'failedAttempts') = 'number'
        AND jsonb_typeof(state->'status') = 'string'
        AND jsonb_typeof(state->'consentVersion') = 'string'
    )
) IS TRUE);

GRANT SELECT
ON public.paisarule_customer_notification_otp_t1
TO paisarule_api_runtime;

GRANT INSERT (
    owner_id,business_id,branch_id,customer_id
)
ON public.paisarule_customer_notification_otp_t1
TO paisarule_api_runtime;

GRANT UPDATE (state,updated_at)
ON public.paisarule_customer_notification_otp_t1
TO paisarule_api_runtime;

GRANT INSERT (
    owner_id,business_id,branch_id,customer_id,
    challenge_id,verified_email,consent_version,
    verified_at,actor_owner_id
)
ON public.paisarule_customer_notification_consent_t1
TO paisarule_api_runtime;

GRANT UPDATE (
    verified_email,email_verified_at,consent_at
)
ON public.paisarule_notification_preferences
TO paisarule_api_runtime;

COMMIT;