BEGIN;

CREATE ROLE paisarule_notification_scheduler
NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB
NOCREATEROLE NOREPLICATION NOBYPASSRLS;

GRANT USAGE ON SCHEMA public
TO paisarule_notification_scheduler;

CREATE TABLE public.paisarule_notification_daily_runs (
    owner_id uuid NOT NULL,
    business_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    run_date date NOT NULL,
    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    PRIMARY KEY (
        owner_id,business_id,branch_id,run_date
    )
);

ALTER TABLE public.paisarule_notification_daily_runs
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.paisarule_notification_daily_runs
FORCE ROW LEVEL SECURITY;

REVOKE ALL ON
    public.paisarule_notification_daily_runs
FROM PUBLIC,paisarule_api_login,paisarule_api_runtime;

CREATE POLICY t7_daily_scheduler_scope
ON public.paisarule_notification_daily_runs
TO paisarule_notification_scheduler
USING (
    owner_id::text=current_setting('paisarule.owner_id',true)
    AND business_id::text=current_setting('paisarule.business_id',true)
    AND branch_id::text=current_setting('paisarule.branch_id',true)
)
WITH CHECK (
    owner_id::text=current_setting('paisarule.owner_id',true)
    AND business_id::text=current_setting('paisarule.business_id',true)
    AND branch_id::text=current_setting('paisarule.branch_id',true)
    AND run_date=(
        clock_timestamp() AT TIME ZONE 'Asia/Kolkata'
    )::date
);

GRANT SELECT (
    owner_id,business_id,branch_id,run_date
)
ON public.paisarule_notification_daily_runs
TO paisarule_notification_scheduler;

GRANT INSERT (
    owner_id,business_id,branch_id,run_date
)
ON public.paisarule_notification_daily_runs
TO paisarule_notification_scheduler;

COMMIT;