BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

LOCK TABLE public.paisarule_loan_drafts
IN SHARE ROW EXCLUSIVE MODE;

DO $guard$
DECLARE
    original_definition text;
BEGIN
    SELECT indexdef
      INTO original_definition
      FROM pg_indexes
     WHERE schemaname = 'public'
       AND tablename = 'paisarule_loan_drafts'
       AND indexname =
           'paisarule_loan_one_unfinished_mode_d521';

    IF original_definition IS DISTINCT FROM
       'CREATE UNIQUE INDEX paisarule_loan_one_unfinished_mode_d521 ON public.paisarule_loan_drafts USING btree (owner_id, business_id, branch_id, mode) WHERE (status = ''UNFINISHED''::text)'
    THEN
        RAISE EXCEPTION 'ORIGINAL_INDEX_AUTHORITY_CHANGED';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_class
        WHERE oid IN (
            'public.paisarule_loan_drafts'::regclass,
            'public.paisarule_loan_draft_create_requests'::regclass
        )
        AND (
            NOT relrowsecurity
            OR NOT relforcerowsecurity
        )
    ) THEN
        RAISE EXCEPTION 'ROW_SECURITY_CHANGED';
    END IF;
END
$guard$;

CREATE UNIQUE INDEX
    paisarule_loan_one_unfinished_gold_f8
ON public.paisarule_loan_drafts
    (owner_id, business_id, branch_id, mode)
WHERE status = 'UNFINISHED'
  AND mode = 'GOLD';

CREATE INDEX
    paisarule_loan_unfinished_standard_f8
ON public.paisarule_loan_drafts
    (owner_id, business_id, branch_id,
     updated_at DESC, draft_id)
WHERE status = 'UNFINISHED'
  AND mode = 'STANDARD';

DROP INDEX public.paisarule_loan_one_unfinished_mode_d521;

DO $verify$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index
        WHERE indexrelid =
            'public.paisarule_loan_one_unfinished_gold_f8'::regclass
          AND indisunique
          AND indisvalid
          AND indisready
    ) THEN
        RAISE EXCEPTION 'GOLD_INDEX_NOT_VERIFIED';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_index
        WHERE indexrelid =
            'public.paisarule_loan_unfinished_standard_f8'::regclass
          AND NOT indisunique
          AND indisvalid
          AND indisready
    ) THEN
        RAISE EXCEPTION 'STANDARD_INDEX_NOT_VERIFIED';
    END IF;
END
$verify$;

-- Preparation only.
-- Production commit requires separate authorization.
COMMIT;