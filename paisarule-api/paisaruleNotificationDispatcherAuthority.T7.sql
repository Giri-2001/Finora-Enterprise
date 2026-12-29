BEGIN;

-- Notification reader has no login or administrative authority.

CREATE ROLE paisarule_notification_dispatch_reader
NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB
NOCREATEROLE NOREPLICATION NOBYPASSRLS;

GRANT USAGE ON SCHEMA public
TO paisarule_notification_dispatch_reader;

-- Fail closed if the existing source relations do not
-- have their expected RLS protection.

DO $guard$
DECLARE
    relation_name text;
    protected_count integer;
BEGIN
    FOREACH relation_name IN ARRAY ARRAY[
        'paisarule_customers',
        'paisarule_registration_applications',
        'paisarule_registration_application_profiles',
        'paisarule_businesses',
        'paisarule_branches',
        'paisarule_notification_outbox'
    ]
    LOOP
        SELECT count(*) INTO protected_count
        FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n
          ON n.oid=c.relnamespace
        WHERE n.nspname='public'
          AND c.relname=relation_name
          AND c.relrowsecurity
          AND c.relforcerowsecurity;

        IF protected_count<>1 THEN
            RAISE EXCEPTION
                'DISPATCH_READER_RLS_REQUIRED: %',
                relation_name;
        END IF;
    END LOOP;
END
$guard$;

GRANT SELECT (
    owner_id,business_id,branch_id,
    customer_id,profile
)
ON public.paisarule_customers
TO paisarule_notification_dispatch_reader;

-- Row-lock privilege only; actual writes prohibited.

GRANT UPDATE(customer_id)
ON public.paisarule_customers
TO paisarule_notification_dispatch_reader;

CREATE POLICY t7_dispatch_reader_customer_select
ON public.paisarule_customers
FOR SELECT
TO paisarule_notification_dispatch_reader
USING (
    owner_id::text=current_setting('paisarule.owner_id',true)
    AND business_id::text=current_setting('paisarule.business_id',true)
    AND branch_id::text=current_setting('paisarule.branch_id',true)
);

CREATE POLICY t7_dispatch_reader_customer_lock
ON public.paisarule_customers
FOR UPDATE
TO paisarule_notification_dispatch_reader
USING (
    owner_id::text=current_setting('paisarule.owner_id',true)
    AND business_id::text=current_setting('paisarule.business_id',true)
    AND branch_id::text=current_setting('paisarule.branch_id',true)
)
WITH CHECK (false);

CREATE POLICY t7_dispatch_reader_customer_write_denial
ON public.paisarule_customers
AS RESTRICTIVE
FOR UPDATE
TO paisarule_notification_dispatch_reader
USING (true)
WITH CHECK (false);

-- Existing business identity authority.

GRANT SELECT (
    registration_intent_id,
    business_id,
    branch_id,
    approval_status
)
ON public.paisarule_registration_applications
TO paisarule_notification_dispatch_reader;

GRANT SELECT (
    registration_intent_id,
    business_name,
    branch_area
)
ON public.paisarule_registration_application_profiles
TO paisarule_notification_dispatch_reader;

GRANT SELECT (
    registration_intent_id,
    business_id,
    access_status
)
ON public.paisarule_businesses
TO paisarule_notification_dispatch_reader;

GRANT SELECT (
    registration_intent_id,
    business_id,
    branch_id,
    access_status
)
ON public.paisarule_branches
TO paisarule_notification_dispatch_reader;

CREATE POLICY t7_dispatch_reader_application
ON public.paisarule_registration_applications
FOR SELECT
TO paisarule_notification_dispatch_reader
USING (
    registration_intent_id::text=
        current_setting('paisarule.owner_id',true)
    AND business_id::text=
        current_setting('paisarule.business_id',true)
    AND branch_id::text=
        current_setting('paisarule.branch_id',true)
);

CREATE POLICY t7_dispatch_reader_profile
ON public.paisarule_registration_application_profiles
FOR SELECT
TO paisarule_notification_dispatch_reader
USING (
    registration_intent_id::text=
        current_setting('paisarule.owner_id',true)
);

CREATE POLICY t7_dispatch_reader_business
ON public.paisarule_businesses
FOR SELECT
TO paisarule_notification_dispatch_reader
USING (
    registration_intent_id::text=
        current_setting('paisarule.owner_id',true)
    AND business_id::text=
        current_setting('paisarule.business_id',true)
);

CREATE POLICY t7_dispatch_reader_branch
ON public.paisarule_branches
FOR SELECT
TO paisarule_notification_dispatch_reader
USING (
    registration_intent_id::text=
        current_setting('paisarule.owner_id',true)
    AND business_id::text=
        current_setting('paisarule.business_id',true)
    AND branch_id::text=
        current_setting('paisarule.branch_id',true)
);

-- Queue discovery exposes only internal routing metadata,
-- never customer email, amount, name or message content.

GRANT SELECT (
    notification_id,
    owner_id,business_id,branch_id,
    status,scheduled_at
)
ON public.paisarule_notification_outbox
TO paisarule_notification_dispatch_reader;

CREATE POLICY t7_dispatch_reader_due_metadata
ON public.paisarule_notification_outbox
FOR SELECT
TO paisarule_notification_dispatch_reader
USING (true);

GRANT CREATE ON SCHEMA public
TO paisarule_notification_dispatch_reader;

CREATE FUNCTION public.paisarule_t7_dispatch_customer(
    p_customer_id text
)
RETURNS TABLE(
    customer_id text,
    profile jsonb
)
LANGUAGE sql
SECURITY DEFINER
SET search_path=pg_catalog,public
SET row_security=on
AS $body$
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
                'fullName',c.profile#>'{basic,fullName}',
                'mobileNumber',c.profile#>'{basic,mobileNumber}',
                'email',c.profile#>'{basic,email}'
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

      AND c.customer_id=p_customer_id

      AND p_customer_id ~ '^PAISA-CUS-[0-9]{6}$'
      AND p_customer_id<>'PAISA-CUS-000000'

    FOR SHARE OF c;
$body$;

ALTER FUNCTION public.paisarule_t7_dispatch_customer(text)
OWNER TO paisarule_notification_dispatch_reader;

CREATE FUNCTION public.paisarule_t7_dispatch_business()
RETURNS TABLE(
    business_name text,
    branch_name text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path=pg_catalog,public
SET row_security=on
AS $body$
    SELECT
        p.business_name::text,
        p.branch_area::text

    FROM public.paisarule_registration_applications a

    JOIN public.paisarule_registration_application_profiles p
      ON p.registration_intent_id=a.registration_intent_id

    JOIN public.paisarule_businesses b
      ON b.registration_intent_id=a.registration_intent_id
     AND b.business_id=a.business_id

    JOIN public.paisarule_branches br
      ON br.registration_intent_id=a.registration_intent_id
     AND br.business_id=a.business_id
     AND br.branch_id=a.branch_id

    WHERE a.registration_intent_id::text=
        current_setting('paisarule.owner_id',true)

      AND a.business_id::text=
        current_setting('paisarule.business_id',true)

      AND a.branch_id::text=
        current_setting('paisarule.branch_id',true)

      AND a.approval_status IN (
          'APPROVED','SELF_REGISTERED'
      )

      AND b.access_status='ACTIVE'
      AND br.access_status='ACTIVE';
$body$;

ALTER FUNCTION public.paisarule_t7_dispatch_business()
OWNER TO paisarule_notification_dispatch_reader;

CREATE FUNCTION public.paisarule_t7_dispatch_due(
    p_limit integer
)
RETURNS TABLE(
    notification_id bigint,
    owner_id uuid,
    business_id uuid,
    branch_id uuid
)
LANGUAGE sql
SECURITY DEFINER
SET search_path=pg_catalog,public
SET row_security=on
AS $body$
    SELECT
        n.notification_id,
        n.owner_id,
        n.business_id,
        n.branch_id

    FROM public.paisarule_notification_outbox n

    WHERE n.status IN ('QUEUED','QUOTA_PENDING')
      AND n.scheduled_at<=clock_timestamp()
      AND p_limit BETWEEN 1 AND 100

    ORDER BY n.scheduled_at,n.notification_id

    LIMIT CASE
        WHEN p_limit BETWEEN 1 AND 100
        THEN p_limit
        ELSE 0
    END;
$body$;

ALTER FUNCTION public.paisarule_t7_dispatch_due(integer)
OWNER TO paisarule_notification_dispatch_reader;

REVOKE CREATE ON SCHEMA public
FROM paisarule_notification_dispatch_reader;

REVOKE ALL ON FUNCTION
    public.paisarule_t7_dispatch_customer(text),
    public.paisarule_t7_dispatch_business(),
    public.paisarule_t7_dispatch_due(integer)
FROM PUBLIC,paisarule_api_login,paisarule_api_runtime;

GRANT EXECUTE ON FUNCTION
    public.paisarule_t7_dispatch_customer(text),
    public.paisarule_t7_dispatch_business(),
    public.paisarule_t7_dispatch_due(integer)
TO paisarule_notification_dispatcher;

COMMIT;