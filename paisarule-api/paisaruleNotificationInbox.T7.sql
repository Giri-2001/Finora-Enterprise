BEGIN;

CREATE TABLE public.paisarule_notification_read_marks(
    owner_id uuid NOT NULL,
    business_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    notification_id bigint NOT NULL,
    seen_version timestamptz NOT NULL,
    read_at timestamptz NOT NULL DEFAULT clock_timestamp(),

    PRIMARY KEY(
        owner_id,business_id,branch_id,notification_id
    ),

    FOREIGN KEY(
        owner_id,business_id,branch_id,notification_id
    )
    REFERENCES public.paisarule_notification_outbox(
        owner_id,business_id,branch_id,notification_id
    )
    ON DELETE CASCADE
);

ALTER TABLE public.paisarule_notification_read_marks
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.paisarule_notification_read_marks
FORCE ROW LEVEL SECURITY;

REVOKE ALL
ON public.paisarule_notification_read_marks
FROM PUBLIC,paisarule_api_login,paisarule_api_runtime;

CREATE POLICY t7_read_mark_scope
ON public.paisarule_notification_read_marks
TO paisarule_api_runtime
USING (
    owner_id::text=current_setting('paisarule.owner_id',true)
    AND business_id::text=current_setting('paisarule.business_id',true)
    AND branch_id::text=current_setting('paisarule.branch_id',true)
)
WITH CHECK (
    owner_id::text=current_setting('paisarule.owner_id',true)
    AND business_id::text=current_setting('paisarule.business_id',true)
    AND branch_id::text=current_setting('paisarule.branch_id',true)
    AND EXISTS (
        SELECT 1
        FROM public.paisarule_notification_outbox o
        WHERE o.owner_id=paisarule_notification_read_marks.owner_id
          AND o.business_id=paisarule_notification_read_marks.business_id
          AND o.branch_id=paisarule_notification_read_marks.branch_id
          AND o.notification_id=paisarule_notification_read_marks.notification_id
          AND o.updated_at=paisarule_notification_read_marks.seen_version
    )
);

GRANT SELECT (
    owner_id,business_id,branch_id,
    notification_id,seen_version,read_at
)
ON public.paisarule_notification_read_marks
TO paisarule_api_runtime;

GRANT INSERT (
    owner_id,business_id,branch_id,
    notification_id,seen_version
)
ON public.paisarule_notification_read_marks
TO paisarule_api_runtime;

GRANT UPDATE(seen_version)
ON public.paisarule_notification_read_marks
TO paisarule_api_runtime;

CREATE FUNCTION public.paisarule_t7_read_mark_clock()
RETURNS trigger
LANGUAGE plpgsql
SET search_path=pg_catalog,pg_temp
AS $function$
BEGIN
    NEW.read_at=clock_timestamp();
    RETURN NEW;
END
$function$;

CREATE TRIGGER t7_read_mark_clock
BEFORE UPDATE
ON public.paisarule_notification_read_marks
FOR EACH ROW
EXECUTE FUNCTION public.paisarule_t7_read_mark_clock();

REVOKE ALL
ON FUNCTION public.paisarule_t7_read_mark_clock()
FROM PUBLIC;

GRANT SELECT (
    owner_id,business_id,branch_id,
    notification_id,customer_id,
    notification_type,source_reference,
    event_payload,business_date,amount_paise,
    recipient_email,status,
    scheduled_at,created_at,updated_at,
    sent_at,delivered_at,failed_at,
    failure_code,failure_reason
)
ON public.paisarule_notification_outbox
TO paisarule_api_runtime;

COMMIT;