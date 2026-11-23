-- PAISARULE D511
-- PROPOSED MIGRATION ONLY. DO NOT EXECUTE YET.
--
-- Requires schema review against the real
-- isolated PostgreSQL database before use.
-- Production application is NOT authorized.
--
-- Never grant direct browser access.
-- Never expose encrypted_payload in HTTP responses.

CREATE TABLE IF NOT EXISTS
public.paisarule_owner_welcome_outbox (
  registration_intent_id UUID PRIMARY KEY
    REFERENCES
    public.paisarule_owner_setup_invitations(
      registration_intent_id
    ),

  encrypted_payload JSONB NOT NULL,

  delivery_status TEXT NOT NULL
    DEFAULT 'NOT_SENT'
    CHECK (
      delivery_status IN (
        'NOT_SENT',
        'SENDING',
        'PROVIDER_ACCEPTED',
        'DELIVERY_FAILED',
        'DELIVERY_UNCERTAIN'
      )
    ),

  claim_id UUID,

  attempt_count INTEGER NOT NULL DEFAULT 0
    CHECK (attempt_count >= 0),

  provider_message_id TEXT,

  created_at TIMESTAMPTZ NOT NULL
    DEFAULT clock_timestamp(),

  updated_at TIMESTAMPTZ NOT NULL
    DEFAULT clock_timestamp()
);

-- Additional controls needed before activation:
-- 1. Dedicated least-privilege DB role.
-- 2. Encryption key management and rotation.
-- 3. Atomic claim/finalize integration.
-- 4. Crash recovery and provider reconciliation.
-- 5. Retention and token-payload cleanup.
-- 6. Isolated PostgreSQL integration tests.
-- 7. Production migration approval.