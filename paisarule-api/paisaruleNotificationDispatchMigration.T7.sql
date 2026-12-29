CREATE ROLE paisarule_notification_dispatcher
NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB
NOCREATEROLE NOREPLICATION NOBYPASSRLS;

GRANT USAGE ON SCHEMA public
TO paisarule_notification_dispatcher;

GRANT SELECT
ON public.paisarule_notification_preferences
TO paisarule_notification_dispatcher;

-- Minimum privilege required for a row lock.
GRANT UPDATE(customer_id)
ON public.paisarule_notification_preferences
TO paisarule_notification_dispatcher;

-- Locking is permitted, actual preference updates are denied.
CREATE POLICY t7_dispatch_preference_write_denial
ON public.paisarule_notification_preferences
AS RESTRICTIVE
FOR UPDATE
TO paisarule_notification_dispatcher
USING (true)
WITH CHECK (false);

ALTER TABLE public.paisarule_notification_outbox
ADD COLUMN dispatch_quota_date date;

GRANT SELECT
ON public.paisarule_notification_outbox
TO paisarule_notification_dispatcher;

GRANT UPDATE(
    status, scheduled_at, claimed_at,
    recipient_email, provider_message_id,
    attempt_count, preference_revision,
    failure_code, failure_reason,
    sent_at, delivered_at, failed_at, updated_at,
    lease_token, lease_expires_at, dispatch_quota_date
)
ON public.paisarule_notification_outbox
TO paisarule_notification_dispatcher;

CREATE POLICY t7_customer_daily_quota
ON public.paisarule_notification_quota
TO paisarule_notification_dispatcher
USING (true)
WITH CHECK (true);

GRANT SELECT
ON public.paisarule_notification_quota
TO paisarule_notification_dispatcher;

GRANT INSERT(quota_date)
ON public.paisarule_notification_quota
TO paisarule_notification_dispatcher;

GRANT UPDATE(reserved_count,accepted_count,updated_at)
ON public.paisarule_notification_quota
TO paisarule_notification_dispatcher;

ALTER TABLE public.paisarule_notification_quota
ADD CONSTRAINT notification_customer_daily_cap
CHECK (reserved_count <= 80);

CREATE TABLE public.paisarule_notification_dispatch_attempts (
    attempt_id uuid PRIMARY KEY,
    owner_id uuid NOT NULL,
    business_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    notification_id bigint NOT NULL,
    attempt_number integer NOT NULL CHECK(attempt_number > 0),
    quota_date date NOT NULL,
    recipient_email text NOT NULL,
    provider_message_id text UNIQUE,
    outcome text NOT NULL DEFAULT 'PROCESSING'
      CHECK(outcome IN (
        'PROCESSING','ACCEPTED','REJECTED','UNCERTAIN'
      )),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    completed_at timestamptz,
    UNIQUE(notification_id,attempt_number),
    FOREIGN KEY(owner_id,business_id,branch_id,notification_id)
      REFERENCES public.paisarule_notification_outbox
      (owner_id,business_id,branch_id,notification_id)
      ON DELETE RESTRICT
);

ALTER TABLE public.paisarule_notification_dispatch_attempts
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.paisarule_notification_dispatch_attempts
FORCE ROW LEVEL SECURITY;

REVOKE ALL
ON public.paisarule_notification_dispatch_attempts
FROM PUBLIC,paisarule_api_login,paisarule_api_runtime;

CREATE POLICY t7_dispatch_attempt_scope
ON public.paisarule_notification_dispatch_attempts
TO paisarule_notification_dispatcher
USING(
    owner_id::text=current_setting('paisarule.owner_id',true)
    AND business_id::text=current_setting('paisarule.business_id',true)
    AND branch_id::text=current_setting('paisarule.branch_id',true)
)
WITH CHECK(
    owner_id::text=current_setting('paisarule.owner_id',true)
    AND business_id::text=current_setting('paisarule.business_id',true)
    AND branch_id::text=current_setting('paisarule.branch_id',true)
);

GRANT SELECT
ON public.paisarule_notification_dispatch_attempts
TO paisarule_notification_dispatcher;

GRANT INSERT(
    attempt_id,owner_id,business_id,branch_id,
    notification_id,attempt_number,quota_date,recipient_email
)
ON public.paisarule_notification_dispatch_attempts
TO paisarule_notification_dispatcher;

GRANT UPDATE(outcome,provider_message_id,completed_at)
ON public.paisarule_notification_dispatch_attempts
TO paisarule_notification_dispatcher;