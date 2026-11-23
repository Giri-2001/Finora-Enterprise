-- PAISARULE C-ADMIN R58-D4
-- V6: Atomic delivery claim state foundation.
-- Migration only. No email sending.
-- Apply to isolated test database first.
-- DELIVERY_CLAIMED must be committed before provider send.
-- Never automatically resend a claimed or uncertain OTP.

BEGIN;

ALTER TABLE paisarule_admin.email_verification_challenges
  DROP CONSTRAINT email_verification_challenges_delivery_status_check;

ALTER TABLE paisarule_admin.email_verification_challenges
  ADD CONSTRAINT email_verification_challenges_delivery_status_check
  CHECK (delivery_status IN (
    'PENDING',
    'DELIVERY_CLAIMED',
    'PROVIDER_ACCEPTED',
    'DELIVERY_FAILED',
    'DELIVERY_UNCERTAIN'
  ));

COMMIT;
