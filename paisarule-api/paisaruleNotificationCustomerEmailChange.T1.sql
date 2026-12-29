-- PAISARULE TASK1
-- Customer email change notification security.
-- Production execution requires separate migration approval.
-- SECURITY INVOKER preserves original tenant RLS.

BEGIN;

CREATE FUNCTION public.paisarule_customer_email_change_t1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $body$
DECLARE
    previous_enabled boolean;
    next_revision bigint;
BEGIN

    IF OLD.owner_id IS DISTINCT FROM NEW.owner_id
       OR OLD.business_id IS DISTINCT FROM NEW.business_id
       OR OLD.branch_id IS DISTINCT FROM NEW.branch_id
       OR OLD.customer_id IS DISTINCT FROM NEW.customer_id
    THEN
        RAISE EXCEPTION 'T1_CUSTOMER_EMAIL_SCOPE_MODIFICATION_DENIED';
    END IF;

    IF NEW.owner_id::text IS DISTINCT FROM
            current_setting('paisarule.owner_id',true)
       OR NEW.business_id::text IS DISTINCT FROM
            current_setting('paisarule.business_id',true)
       OR NEW.branch_id::text IS DISTINCT FROM
            current_setting('paisarule.branch_id',true)
    THEN
        RAISE EXCEPTION 'T1_CUSTOMER_EMAIL_SCOPE_REQUIRED';
    END IF;

    -- Invalidate active/pending OTP while retaining
    -- issue and attempt counters.

    UPDATE public.paisarule_customer_notification_otp_t1
    SET state=state || jsonb_build_object(
            'status','FAILED',
            'digest',NULL::text
        ),
        updated_at=clock_timestamp()
    WHERE owner_id=NEW.owner_id
      AND business_id=NEW.business_id
      AND branch_id=NEW.branch_id
      AND customer_id=NEW.customer_id
      AND state->>'status' IN (
          'ACTIVE','PENDING_DELIVERY'
      );

    -- Lock and revoke the existing preference.
    -- No new preference row is invented.

    SELECT enabled
    INTO previous_enabled
    FROM public.paisarule_notification_preferences
    WHERE owner_id=NEW.owner_id
      AND business_id=NEW.business_id
      AND branch_id=NEW.branch_id
      AND customer_id=NEW.customer_id
    FOR UPDATE;

    IF FOUND THEN

        UPDATE public.paisarule_notification_preferences
        SET enabled=false,
            verified_email=NULL,
            email_verified_at=NULL,
            consent_at=NULL,
            last_disabled_at=CASE
                WHEN previous_enabled=true
                THEN clock_timestamp()
                ELSE last_disabled_at
            END,
            revision=revision+1,
            updated_at=clock_timestamp()
        WHERE owner_id=NEW.owner_id
          AND business_id=NEW.business_id
          AND branch_id=NEW.branch_id
          AND customer_id=NEW.customer_id
          AND (
              enabled=true
              OR verified_email IS NOT NULL
              OR email_verified_at IS NOT NULL
              OR consent_at IS NOT NULL
          )
        RETURNING revision INTO next_revision;

        IF previous_enabled=true THEN

            IF next_revision IS NULL THEN
                RAISE EXCEPTION 'T1_EMAIL_CHANGE_DISABLE_FAILED';
            END IF;

            INSERT INTO
                public.paisarule_notification_preference_events
                (
                    owner_id,business_id,branch_id,
                    customer_id,actor_owner_id,
                    action,revision
                )
            VALUES (
                NEW.owner_id,
                NEW.business_id,
                NEW.branch_id,
                NEW.customer_id,
                NEW.owner_id,
                'DISABLED',
                next_revision
            );

        END IF;

    END IF;

    -- Preserve sent history.
    -- Cancel only unsent queue entries.

    UPDATE public.paisarule_notification_outbox
    SET status='CANCELLED_OFF',
        updated_at=clock_timestamp()
    WHERE owner_id=NEW.owner_id
      AND business_id=NEW.business_id
      AND branch_id=NEW.branch_id
      AND customer_id=NEW.customer_id
      AND status IN ('QUEUED','QUOTA_PENDING');

    RETURN NEW;

END;
$body$;

CREATE TRIGGER paisarule_customer_email_change_t1
AFTER UPDATE OF profile
ON public.paisarule_customers
FOR EACH ROW
WHEN (
    (OLD.profile #> '{basic,email}')
    IS DISTINCT FROM
    (NEW.profile #> '{basic,email}')
)
EXECUTE FUNCTION public.paisarule_customer_email_change_t1();

REVOKE ALL
ON FUNCTION public.paisarule_customer_email_change_t1()
FROM PUBLIC;

COMMIT;