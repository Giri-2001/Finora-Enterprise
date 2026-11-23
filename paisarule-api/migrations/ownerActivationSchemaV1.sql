-- PAISARULE J5-F2-R6
-- OWNER ACTIVATION SCHEMA V1
--
-- Prepared migration only.
-- Apply ONLY after isolated database identity verification.
-- Never apply directly to Railway or production.
--
-- Existing registration data is never modified.
-- Passwords and raw setup tokens must never be stored.

BEGIN;

CREATE TABLE public.paisarule_owner_setup_invitations (
    registration_intent_id UUID PRIMARY KEY
        REFERENCES public.paisarule_registration_applications
            (registration_intent_id)
        ON DELETE RESTRICT,

    token_hash CHAR(64) NOT NULL UNIQUE,

    issued_at TIMESTAMPTZ NOT NULL
        DEFAULT NOW(),

    expires_at TIMESTAMPTZ NOT NULL,

    consumed_at TIMESTAMPTZ,

    revoked_at TIMESTAMPTZ,

    delivery_status TEXT NOT NULL
        DEFAULT 'NOT_SENT',

    provider_message_id TEXT,

    created_at TIMESTAMPTZ NOT NULL
        DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL
        DEFAULT NOW(),

    CONSTRAINT pr_owner_setup_token_hash_format
        CHECK (token_hash ~ '^[0-9a-f]{64}$'),

    CONSTRAINT pr_owner_setup_expiry_valid
        CHECK (expires_at > issued_at),

    CONSTRAINT pr_owner_setup_delivery_status
        CHECK (
            delivery_status IN (
                'NOT_SENT',
                'SENDING',
                'PROVIDER_ACCEPTED',
                'DELIVERY_UNCERTAIN',
                'DELIVERY_FAILED'
            )
        ),

    CONSTRAINT pr_owner_setup_not_consumed_and_revoked
        CHECK (
            consumed_at IS NULL
            OR revoked_at IS NULL
        ),

    CONSTRAINT pr_owner_setup_consumed_after_issue
        CHECK (
            consumed_at IS NULL
            OR consumed_at >= issued_at
        ),

    CONSTRAINT pr_owner_setup_revoked_after_issue
        CHECK (
            revoked_at IS NULL
            OR revoked_at >= issued_at
        ),

    CONSTRAINT pr_owner_setup_provider_receipt_format
        CHECK (
            provider_message_id IS NULL
            OR (
                LENGTH(provider_message_id) BETWEEN 1 AND 256
                AND provider_message_id !~ '[[:cntrl:]]'
            )
        )
);

CREATE TABLE public.paisarule_owner_credentials (
    registration_intent_id UUID PRIMARY KEY
        REFERENCES public.paisarule_registration_applications
            (registration_intent_id)
        ON DELETE RESTRICT,

    password_hash TEXT NOT NULL,

    activated_at TIMESTAMPTZ NOT NULL
        DEFAULT NOW(),

    created_at TIMESTAMPTZ NOT NULL
        DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL
        DEFAULT NOW(),

    CONSTRAINT pr_owner_credentials_hash_length
        CHECK (
            LENGTH(password_hash) BETWEEN 40 AND 512
        )
);

COMMIT;