BEGIN;

CREATE ROLE paisarule_notification_delivery
NOLOGIN NOINHERIT NOSUPERUSER
NOCREATEDB NOCREATEROLE
NOREPLICATION NOBYPASSRLS;

GRANT USAGE ON SCHEMA public
TO paisarule_notification_delivery;

CREATE TABLE public.paisarule_notification_provider_inbox(
    message_id text PRIMARY KEY,
    provider_message_id text NOT NULL,
    recipient_email text NOT NULL,
    event_type text NOT NULL CHECK(event_type IN(
        'sent','delivered','delivery_delayed',
        'bounced','failed','suppressed',
        'complained','opened','clicked'
    )),
    event_at timestamptz NOT NULL,
    failure_reason text,
    payload_sha256 text NOT NULL
        CHECK(payload_sha256 ~ '^[0-9a-f]{64}$'),
    received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    processing_result text,
    processed_at timestamptz,
    CHECK(
        (processed_at IS NULL)=(processing_result IS NULL)
    )
);

CREATE INDEX t7_provider_inbox_pending
ON public.paisarule_notification_provider_inbox(
    provider_message_id,received_at
)
WHERE processed_at IS NULL;

ALTER TABLE public.paisarule_notification_provider_inbox
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.paisarule_notification_provider_inbox
FORCE ROW LEVEL SECURITY;

REVOKE ALL
ON public.paisarule_notification_provider_inbox
FROM PUBLIC,paisarule_api_runtime,paisarule_api_login;

CREATE POLICY t7_provider_evidence_scope
ON public.paisarule_notification_provider_inbox
TO paisarule_notification_delivery
USING (true)
WITH CHECK (true);

GRANT SELECT
ON public.paisarule_notification_provider_inbox
TO paisarule_notification_delivery;

GRANT INSERT(
    message_id,provider_message_id,
    recipient_email,event_type,event_at,
    failure_reason,payload_sha256
)
ON public.paisarule_notification_provider_inbox
TO paisarule_notification_delivery;

GRANT UPDATE(processing_result,processed_at)
ON public.paisarule_notification_provider_inbox
TO paisarule_notification_delivery;

GRANT SELECT(
    notification_id,provider_message_id,
    recipient_email,status,sent_at,
    delivered_at,failed_at,failure_code,
    failure_reason,updated_at
)
ON public.paisarule_notification_outbox
TO paisarule_notification_delivery;

GRANT UPDATE(
    status,delivered_at,failed_at,
    failure_code,failure_reason,updated_at
)
ON public.paisarule_notification_outbox
TO paisarule_notification_delivery;

CREATE POLICY t7_delivery_outbox_read
ON public.paisarule_notification_outbox
FOR SELECT
TO paisarule_notification_delivery
USING (
    provider_message_id IS NOT NULL
    AND sent_at IS NOT NULL
);

CREATE POLICY t7_delivery_outbox_read_boundary
ON public.paisarule_notification_outbox
AS RESTRICTIVE
FOR SELECT
TO paisarule_notification_delivery
USING (
    provider_message_id IS NOT NULL
    AND sent_at IS NOT NULL
);

CREATE POLICY t7_delivery_outbox_update
ON public.paisarule_notification_outbox
FOR UPDATE
TO paisarule_notification_delivery
USING (
    provider_message_id IS NOT NULL
    AND status='SENT'
    AND sent_at IS NOT NULL
)
WITH CHECK (
    provider_message_id IS NOT NULL
    AND sent_at IS NOT NULL
    AND status IN(
        'DELIVERED','FAILED','RECONCILIATION_REQUIRED'
    )
);

CREATE POLICY t7_delivery_outbox_update_boundary
ON public.paisarule_notification_outbox
AS RESTRICTIVE
FOR UPDATE
TO paisarule_notification_delivery
USING (
    provider_message_id IS NOT NULL
    AND status='SENT'
    AND sent_at IS NOT NULL
    AND EXISTS (
        SELECT 1
        FROM public.paisarule_notification_provider_inbox e
        WHERE e.provider_message_id=
            paisarule_notification_outbox.provider_message_id
          AND e.recipient_email=
            paisarule_notification_outbox.recipient_email
          AND e.processed_at IS NULL
          AND e.event_type IN(
            'delivered','failed','bounced',
            'suppressed','complained'
          )
    )
)
WITH CHECK (
    provider_message_id IS NOT NULL
    AND sent_at IS NOT NULL
    AND status IN(
        'DELIVERED','FAILED','RECONCILIATION_REQUIRED'
    )
);

COMMIT;