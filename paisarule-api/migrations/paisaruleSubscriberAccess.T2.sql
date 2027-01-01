-- PAISARULE TASK2
-- Approved TASK2 migration with dependent policy cascade.
-- Existing credential and business records are unchanged.
-- Database grants and RLS policies require catalog verification.

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $preflight$
BEGIN
    IF current_database() <> 'railway'
       OR current_user <> 'postgres'
    THEN
        RAISE EXCEPTION 'TASK2_DATABASE_IDENTITY_DENIED';
    END IF;

    IF to_regclass(
        'public.paisarule_subscriber_access'
    ) IS NOT NULL THEN
        RAISE EXCEPTION 'TASK2_TABLE_ALREADY_EXISTS';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_roles
        WHERE rolname = 'paisarule_api_login'
          AND rolcanlogin
          AND NOT rolsuper
          AND NOT rolbypassrls
    ) THEN
        RAISE EXCEPTION 'TASK2_API_ROLE_DENIED';
    END IF;
END
$preflight$;

CREATE TABLE public.paisarule_subscriber_access (

    registration_intent_id UUID PRIMARY KEY

        REFERENCES public.paisarule_owner_credentials
            (registration_intent_id)

        ON UPDATE RESTRICT
        ON DELETE CASCADE,

    mode TEXT NOT NULL DEFAULT 'ACTIVE',

    starts_at TIMESTAMPTZ,

    ends_at TIMESTAMPTZ,

    revision BIGINT NOT NULL DEFAULT 1,

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pr_subscriber_mode_valid CHECK (
        mode IN ('ACTIVE', 'MAINTENANCE', 'BLOCKED')
    ),

    CONSTRAINT pr_subscriber_revision_valid CHECK (
        revision > 0
    ),

    CONSTRAINT pr_subscriber_window_valid CHECK (

        (
            mode = 'ACTIVE'
            AND starts_at IS NULL
            AND ends_at IS NULL
        )

        OR

        (
            mode IN ('MAINTENANCE', 'BLOCKED')
            AND starts_at IS NOT NULL
            AND ends_at IS NOT NULL
            AND isfinite(starts_at)
            AND isfinite(ends_at)
            AND ends_at > starts_at
        )
    )
);

REVOKE ALL
ON TABLE public.paisarule_subscriber_access
FROM PUBLIC;

ALTER TABLE public.paisarule_subscriber_access
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.paisarule_subscriber_access
FORCE ROW LEVEL SECURITY;


GRANT SELECT, INSERT, UPDATE
ON TABLE public.paisarule_subscriber_access
TO paisarule_api_login;

CREATE POLICY pr_subscriber_api_select
ON public.paisarule_subscriber_access
FOR SELECT
TO paisarule_api_login
USING (true);

CREATE POLICY pr_subscriber_api_insert
ON public.paisarule_subscriber_access
FOR INSERT
TO paisarule_api_login
WITH CHECK (true);

CREATE POLICY pr_subscriber_api_update
ON public.paisarule_subscriber_access
FOR UPDATE
TO paisarule_api_login
USING (true)
WITH CHECK (true);

DO $verify$
DECLARE
    target_oid oid :=
        'public.paisarule_subscriber_access'::regclass;
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_class
        WHERE oid = target_oid
          AND relrowsecurity
          AND relforcerowsecurity
    ) THEN
        RAISE EXCEPTION 'TASK2_RLS_VERIFICATION_FAILED';
    END IF;

    IF NOT has_table_privilege(
        'paisarule_api_login', target_oid, 'SELECT'
    ) OR NOT has_table_privilege(
        'paisarule_api_login', target_oid, 'INSERT'
    ) OR NOT has_table_privilege(
        'paisarule_api_login', target_oid, 'UPDATE'
    ) THEN
        RAISE EXCEPTION 'TASK2_API_GRANT_MISSING';
    END IF;

    IF has_table_privilege(
        'paisarule_api_login',
        target_oid,
        'DELETE,TRUNCATE,REFERENCES,TRIGGER'
    ) THEN
        RAISE EXCEPTION 'TASK2_EXCESSIVE_API_PERMISSIONS';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_class c,
        LATERAL aclexplode(
            COALESCE(c.relacl, acldefault('r',c.relowner))
        ) acl
        WHERE c.oid = target_oid
          AND acl.grantee = 0
    ) THEN
        RAISE EXCEPTION 'TASK2_PUBLIC_PERMISSION_DENIED';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_roles r
        WHERE NOT r.rolsuper
          AND r.rolname <> 'paisarule_api_login'
          AND (r.rolcanlogin OR left(r.rolname,3) <> 'pg_')
          AND has_table_privilege(
              r.oid,
              target_oid,
              'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'
          )
    ) THEN
        RAISE EXCEPTION 'TASK2_UNEXPECTED_ROLE_PERMISSION';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_class c,
        LATERAL aclexplode(
            COALESCE(c.relacl, acldefault('r',c.relowner))
        ) acl
        WHERE c.oid = target_oid
          AND acl.grantee <> c.relowner
          AND acl.grantee <> (
              SELECT oid
              FROM pg_roles
              WHERE rolname = 'paisarule_api_login'
          )
    ) THEN
        RAISE EXCEPTION 'TASK2_UNEXPECTED_EXPLICIT_GRANT';
    END IF;

    RAISE NOTICE 'TASK2_PERMISSION_VERIFICATION_PASS';
END
$verify$;

SET LOCAL ROLE paisarule_api_login;

DO $runtime$
BEGIN
    IF current_user <> 'paisarule_api_login' THEN
        RAISE EXCEPTION 'TASK2_RUNTIME_IDENTITY_FAILED';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.paisarule_subscriber_access
    ) THEN
        RAISE EXCEPTION 'TASK2_INITIAL_TABLE_NOT_EMPTY';
    END IF;

    RAISE NOTICE 'TASK2_DEFAULT_ACTIVE_BOUNDARY_PASS';
END
$runtime$;

RESET ROLE;

COMMIT;
