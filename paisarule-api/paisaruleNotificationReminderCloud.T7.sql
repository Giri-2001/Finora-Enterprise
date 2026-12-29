BEGIN;

DO $guard$
DECLARE
    relation_name text;
BEGIN
    FOREACH relation_name IN ARRAY ARRAY[
        'paisarule_loans',
        'paisarule_customers',
        'paisarule_notification_preferences',
        'paisarule_notification_outbox'
    ]
    LOOP
        IF NOT EXISTS (
            SELECT 1
            FROM pg_catalog.pg_class c
            JOIN pg_catalog.pg_namespace n
              ON n.oid=c.relnamespace
            WHERE n.nspname='public'
              AND c.relname=relation_name
              AND c.relrowsecurity
              AND c.relforcerowsecurity
        ) THEN
            RAISE EXCEPTION
                'Required FORCE RLS missing: %',
                relation_name;
        END IF;
    END LOOP;
END
$guard$;

CREATE ROLE paisarule_notification_reminder_reader
NOLOGIN NOINHERIT NOSUPERUSER
NOCREATEDB NOCREATEROLE
NOREPLICATION NOBYPASSRLS;

GRANT USAGE ON SCHEMA public
TO paisarule_notification_reminder_reader;

GRANT SELECT (
    owner_id,business_id,branch_id,
    loan_id,loan_number,customer_id,loan_payload
)
ON public.paisarule_loans
TO paisarule_notification_reminder_reader;

GRANT SELECT (
    owner_id,business_id,branch_id,
    customer_id,profile
)
ON public.paisarule_customers
TO paisarule_notification_reminder_reader;

CREATE POLICY t7_reminder_loan_read
ON public.paisarule_loans
FOR SELECT
TO paisarule_notification_reminder_reader
USING (
    owner_id::text=current_setting('paisarule.owner_id',true)
    AND business_id::text=current_setting('paisarule.business_id',true)
    AND branch_id::text=current_setting('paisarule.branch_id',true)
);

CREATE POLICY t7_reminder_customer_read
ON public.paisarule_customers
FOR SELECT
TO paisarule_notification_reminder_reader
USING (
    owner_id::text=current_setting('paisarule.owner_id',true)
    AND business_id::text=current_setting('paisarule.business_id',true)
    AND branch_id::text=current_setting('paisarule.branch_id',true)
);

CREATE FUNCTION public.paisarule_t7_reminder_loans()
RETURNS TABLE (
    loan_id text,
    loan_number text,
    customer_id text,
    loan_payload jsonb
)
LANGUAGE sql
SECURITY DEFINER
SET search_path=pg_catalog,pg_temp
SET row_security=on
AS $function$
    SELECT
        l.loan_id::text,
        l.loan_number::text,
        l.customer_id::text,
        COALESCE(
            (
                SELECT jsonb_object_agg(e.key,e.value)
                FROM jsonb_each(l.loan_payload) AS e
                WHERE e.key=ANY(ARRAY[
                    'id','loanNumber','customerId',
                    'customerName','phoneNumber',
                    'amount','outstanding','status',
                    'schedule','emiSchedule',
                    'installments','lateFee'
                ])
            ),
            '{}'::jsonb
        )
    FROM public.paisarule_loans l
    WHERE l.owner_id::text=
        current_setting('paisarule.owner_id',true)
      AND l.business_id::text=
        current_setting('paisarule.business_id',true)
      AND l.branch_id::text=
        current_setting('paisarule.branch_id',true)
    ORDER BY l.loan_id
$function$;

ALTER FUNCTION public.paisarule_t7_reminder_loans()
OWNER TO paisarule_notification_reminder_reader;

CREATE FUNCTION public.paisarule_t7_reminder_customer(
    requested_customer text
)
RETURNS TABLE (
    customer_id text,
    profile jsonb
)
LANGUAGE sql
SECURITY DEFINER
SET search_path=pg_catalog,pg_temp
SET row_security=on
AS $function$
    SELECT
        c.customer_id::text,
        jsonb_build_object(
            'identity',jsonb_build_object(
                'customerId',c.profile#>'{identity,customerId}',
                'businessId',c.profile#>'{identity,businessId}',
                'branchId',c.profile#>'{identity,branchId}',
                'isActive',c.profile#>'{identity,isActive}',
                'isDeleted',c.profile#>'{identity,isDeleted}'
            ),
            'basic',jsonb_build_object(
                'email',c.profile#>'{basic,email}',
                'fullName',c.profile#>'{basic,fullName}',
                'mobileNumber',c.profile#>'{basic,mobileNumber}'
            ),
            'internal',jsonb_build_object(
                'isDeleted',c.profile#>'{internal,isDeleted}'
            )
        )
    FROM public.paisarule_customers c
    WHERE c.owner_id::text=
        current_setting('paisarule.owner_id',true)
      AND c.business_id::text=
        current_setting('paisarule.business_id',true)
      AND c.branch_id::text=
        current_setting('paisarule.branch_id',true)
      AND c.customer_id::text=requested_customer
$function$;

ALTER FUNCTION public.paisarule_t7_reminder_customer(text)
OWNER TO paisarule_notification_reminder_reader;

REVOKE ALL ON FUNCTION
    public.paisarule_t7_reminder_loans()
FROM PUBLIC,paisarule_api_runtime,paisarule_api_login;

REVOKE ALL ON FUNCTION
    public.paisarule_t7_reminder_customer(text)
FROM PUBLIC,paisarule_api_runtime,paisarule_api_login;

GRANT EXECUTE ON FUNCTION
    public.paisarule_t7_reminder_loans()
TO paisarule_notification_scheduler;

GRANT EXECUTE ON FUNCTION
    public.paisarule_t7_reminder_customer(text)
TO paisarule_notification_scheduler;

GRANT SELECT (
    owner_id,business_id,branch_id,customer_id,
    enabled,verified_email,email_verified_at,
    consent_at,revision
)
ON public.paisarule_notification_preferences
TO paisarule_notification_scheduler;

CREATE POLICY t7_reminder_preference_read
ON public.paisarule_notification_preferences
FOR SELECT
TO paisarule_notification_scheduler
USING (
    owner_id::text=current_setting('paisarule.owner_id',true)
    AND business_id::text=current_setting('paisarule.business_id',true)
    AND branch_id::text=current_setting('paisarule.branch_id',true)
);

GRANT SELECT (
    notification_id,owner_id,business_id,branch_id,
    customer_id,notification_type,event_key,
    source_reference,business_date,amount_paise,
    provider_idempotency_key,event_payload
)
ON public.paisarule_notification_outbox
TO paisarule_notification_scheduler;

GRANT INSERT (
    owner_id,business_id,branch_id,customer_id,
    notification_type,event_key,source_reference,
    business_date,amount_paise,preference_revision,
    provider_idempotency_key,event_payload
)
ON public.paisarule_notification_outbox
TO paisarule_notification_scheduler;

CREATE POLICY t7_reminder_outbox_read
ON public.paisarule_notification_outbox
FOR SELECT
TO paisarule_notification_scheduler
USING (
    owner_id::text=current_setting('paisarule.owner_id',true)
    AND business_id::text=current_setting('paisarule.business_id',true)
    AND branch_id::text=current_setting('paisarule.branch_id',true)
    AND notification_type IN ('UPCOMING_EMI','OVERDUE_EMI')
);

CREATE POLICY t7_reminder_outbox_insert
ON public.paisarule_notification_outbox
FOR INSERT
TO paisarule_notification_scheduler
WITH CHECK (
    owner_id::text=current_setting('paisarule.owner_id',true)
    AND business_id::text=current_setting('paisarule.business_id',true)
    AND branch_id::text=current_setting('paisarule.branch_id',true)
    AND notification_type IN ('UPCOMING_EMI','OVERDUE_EMI')
    AND status='QUEUED'
    AND event_payload->>'reminderDate'=
        ((clock_timestamp() AT TIME ZONE 'Asia/Kolkata')::date)::text
);

CREATE POLICY t7_reminder_outbox_read_restriction
ON public.paisarule_notification_outbox
AS RESTRICTIVE
FOR SELECT
TO paisarule_notification_scheduler
USING (
    notification_type IN ('UPCOMING_EMI','OVERDUE_EMI')
    AND owner_id::text=current_setting('paisarule.owner_id',true)
    AND business_id::text=current_setting('paisarule.business_id',true)
    AND branch_id::text=current_setting('paisarule.branch_id',true)
);

CREATE POLICY t7_reminder_outbox_insert_restriction
ON public.paisarule_notification_outbox
AS RESTRICTIVE
FOR INSERT
TO paisarule_notification_scheduler
WITH CHECK (
    notification_type IN ('UPCOMING_EMI','OVERDUE_EMI')
    AND owner_id::text=current_setting('paisarule.owner_id',true)
    AND business_id::text=current_setting('paisarule.business_id',true)
    AND branch_id::text=current_setting('paisarule.branch_id',true)
    AND status='QUEUED'
    AND event_payload->>'reminderDate'=
        ((clock_timestamp() AT TIME ZONE 'Asia/Kolkata')::date)::text
);

COMMIT;