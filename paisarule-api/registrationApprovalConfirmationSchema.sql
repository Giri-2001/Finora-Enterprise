-- PAISARULE FAST-TRACK R9
-- Approval confirmation only.
-- Separate from Owner Setup Invitation delivery.
--
-- LOCAL TEST DATABASE ONLY.
-- DO NOT run against Railway / production.
--
-- No automatic delivery retries.

BEGIN;

DO $pr_confirmation_guard$
BEGIN
  IF current_database() <> 'paisarule_atomic_test'
     OR current_user <> 'paisarule_dev_admin'
     OR inet_server_port() <> 55441
     OR host(inet_server_addr()) <> '127.0.0.1'
  THEN
    RAISE EXCEPTION
      'PAISARULE_LOCAL_TEST_DATABASE_REQUIRED';
  END IF;
END
$pr_confirmation_guard$;

CREATE TABLE public.paisarule_approval_confirmation_deliveries (
  registration_intent_id UUID PRIMARY KEY
    REFERENCES public.paisarule_registration_applications(
      registration_intent_id
    ),

  delivery_status TEXT NOT NULL
    CHECK (
      delivery_status IN (
        'SENDING',
        'PROVIDER_ACCEPTED',
        'DELIVERY_FAILED',
        'DELIVERY_UNCERTAIN'
      )
    ),

  provider_message_id UUID NULL,

  created_at TIMESTAMPTZ NOT NULL
    DEFAULT clock_timestamp(),

  updated_at TIMESTAMPTZ NOT NULL
    DEFAULT clock_timestamp(),

  CONSTRAINT paisarule_confirmation_message_state
    CHECK (
      (
        delivery_status = 'PROVIDER_ACCEPTED'
        AND provider_message_id IS NOT NULL
      )
      OR
      (
        delivery_status <> 'PROVIDER_ACCEPTED'
        AND provider_message_id IS NULL
      )
    )
);

COMMIT;