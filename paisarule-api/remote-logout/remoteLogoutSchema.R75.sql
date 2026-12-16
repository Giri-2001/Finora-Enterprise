-- PAISARULE R75
-- DRAFT ONLY: NOT APPROVED FOR PRODUCTION EXECUTION.
-- Existing owner sessions and business records preserved.
-- No automatic session revocation.

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $guard$
BEGIN

    IF current_database() NOT LIKE
        'paisarule_remote_logout_staging%' THEN

        RAISE EXCEPTION
            'R75: Dedicated staging database required';

    END IF;

    IF to_regclass(
        'public.paisarule_owner_sessions'
    ) IS NULL THEN

        RAISE EXCEPTION
            'R75: Existing session table required';

    END IF;

END
$guard$;

ALTER TABLE public.paisarule_owner_sessions

    ADD COLUMN device_name TEXT,

    ADD COLUMN device_platform TEXT,

    ADD COLUMN device_os TEXT,

    ADD COLUMN device_client TEXT,

    ADD COLUMN device_metadata_at TIMESTAMPTZ,

    ADD COLUMN location_city TEXT,

    ADD COLUMN location_region TEXT,

    ADD COLUMN location_country_code TEXT,

    ADD COLUMN location_source TEXT,

    ADD COLUMN location_recorded_at TIMESTAMPTZ,

    ADD CONSTRAINT pr_remote_location_city_ck
    CHECK (
        location_city IS NULL
        OR char_length(location_city)
            BETWEEN 1 AND 128
    ),

    ADD CONSTRAINT pr_remote_location_region_ck
    CHECK (
        location_region IS NULL
        OR char_length(location_region)
            BETWEEN 1 AND 128
    ),

    ADD CONSTRAINT pr_remote_location_country_ck
    CHECK (
        location_country_code IS NULL
        OR location_country_code ~ '^[A-Z]{2}$'
    ),

    ADD CONSTRAINT pr_remote_location_source_ck
    CHECK (
        location_source IS NULL
        OR location_source = 'CLOUDFLARE_IP_APPROXIMATE'
    ),

    ADD CONSTRAINT pr_remote_location_presence_ck
    CHECK (
        (
            location_source IS NULL
            AND location_city IS NULL
            AND location_region IS NULL
            AND location_country_code IS NULL
            AND location_recorded_at IS NULL
        )
        OR
        (
            location_source IS NOT NULL
            AND location_source = 'CLOUDFLARE_IP_APPROXIMATE'
            AND location_recorded_at IS NOT NULL
            AND (
                location_city IS NOT NULL
                OR location_region IS NOT NULL
                OR location_country_code IS NOT NULL
            )
        )
    ),

    ADD CONSTRAINT pr_remote_device_platform_ck
    CHECK (
        device_platform IS NULL
        OR device_platform IN (
            'WEBSITE',
            'WINDOWS_EXE',
            'ANDROID_APK',
            'UNKNOWN'
        )
    ),

    ADD CONSTRAINT pr_remote_device_name_ck
    CHECK (
        device_name IS NULL
        OR char_length(device_name)
            BETWEEN 1 AND 128
    ),

    ADD CONSTRAINT pr_remote_device_os_ck
    CHECK (
        device_os IS NULL
        OR char_length(device_os)
            BETWEEN 1 AND 128
    ),

    ADD CONSTRAINT pr_remote_device_client_ck
    CHECK (
        device_client IS NULL
        OR char_length(device_client)
            BETWEEN 1 AND 128
    );

-- No plaintext OTP or session bearer token.
-- A challenge must authorize exactly one
-- previously identified owner session.

CREATE TABLE
public.paisarule_remote_logout_challenges (

    challenge_id UUID PRIMARY KEY,

    owner_id UUID NOT NULL,

    business_id UUID NOT NULL,

    branch_id UUID NOT NULL,

    target_session_id UUID NOT NULL
        REFERENCES public.paisarule_owner_sessions
            (session_id)
        ON DELETE RESTRICT,

    recipient_digest TEXT NOT NULL
        CHECK (
            recipient_digest ~ '^[a-f0-9]{64}$'
        ),

    otp_digest TEXT NOT NULL
        CHECK (
            otp_digest ~ '^[a-f0-9]{64}$'
        ),

    otp_salt TEXT NOT NULL
        CHECK (
            otp_salt ~ '^[a-f0-9]{64}$'
        ),

    issued_at TIMESTAMPTZ NOT NULL,

    expires_at TIMESTAMPTZ NOT NULL,

    resend_after TIMESTAMPTZ NOT NULL,

    failed_attempts INTEGER NOT NULL
        DEFAULT 0
        CHECK (
            failed_attempts BETWEEN 0 AND 5
        ),

    delivery_status TEXT NOT NULL
        DEFAULT 'PENDING'
        CHECK (
            delivery_status IN (
                'PENDING',
                'SENT',
                'FAILED'
            )
        ),

    delivered_at TIMESTAMPTZ,

    consumed_at TIMESTAMPTZ,

    revoked_at TIMESTAMPTZ,

    CONSTRAINT pr_remote_otp_expiry_ck
        CHECK (
            expires_at =
            issued_at + INTERVAL '5 minutes'
        ),

    CONSTRAINT pr_remote_otp_resend_ck
        CHECK (
            resend_after =
            issued_at + INTERVAL '60 seconds'
        ),

    CONSTRAINT pr_remote_otp_time_ck
        CHECK (
            (consumed_at IS NULL
                OR (
                    consumed_at >= issued_at
                    AND consumed_at < expires_at
                ))
            AND
            (revoked_at IS NULL
                OR revoked_at >= issued_at)
        ),

    CONSTRAINT pr_remote_otp_delivery_ck
        CHECK (
            (
                delivery_status = 'SENT'
                AND delivered_at IS NOT NULL
            )
            OR
            (
                delivery_status IN (
                    'PENDING', 'FAILED'
                )
                AND delivered_at IS NULL
            )
        ),

    CONSTRAINT pr_remote_otp_consumption_ck
        CHECK (
            consumed_at IS NULL
            OR (
                delivery_status = 'SENT'
                AND delivered_at <= consumed_at
                AND revoked_at IS NULL
                AND failed_attempts < 5
            )
        )
);

-- Server must revoke the previous challenge
-- before issuing a replacement, atomically.

CREATE UNIQUE INDEX
pr_remote_logout_one_open_challenge

ON public.paisarule_remote_logout_challenges
    (owner_id)

WHERE consumed_at IS NULL
  AND revoked_at IS NULL;

CREATE INDEX pr_remote_logout_expiry_idx

ON public.paisarule_remote_logout_challenges
    (expires_at);

-- Dedicated opaque recovery intent.
-- Created only after correct password and
-- active-session conflict are verified.

CREATE TABLE
public.paisarule_remote_logout_intents (

    intent_id UUID PRIMARY KEY,

    intent_digest TEXT NOT NULL UNIQUE

        CHECK (
            intent_digest ~ '^[a-f0-9]{64}$'
        ),

    owner_id UUID NOT NULL,

    business_id UUID NOT NULL,

    branch_id UUID NOT NULL,

    target_session_id UUID NOT NULL

        REFERENCES public.paisarule_owner_sessions
            (session_id)
        ON DELETE RESTRICT,

    created_at TIMESTAMPTZ NOT NULL,

    expires_at TIMESTAMPTZ NOT NULL,

    consumed_at TIMESTAMPTZ,

    revoked_at TIMESTAMPTZ,

    CONSTRAINT pr_remote_intent_expiry_ck
        CHECK (
            expires_at =
            created_at + INTERVAL '10 minutes'
        ),

    CONSTRAINT pr_remote_intent_time_ck
        CHECK (
            consumed_at IS NULL
            OR (
                consumed_at >= created_at
                AND consumed_at < expires_at
            )
        )
);

CREATE INDEX pr_remote_logout_intent_owner_idx

ON public.paisarule_remote_logout_intents
    (owner_id, expires_at);

-- Database-backed rate admission.
-- Values are keyed hashes, never raw IP or Gmail.

CREATE TABLE
public.paisarule_remote_logout_rate_limits (

    operation TEXT NOT NULL

        CHECK (
            operation IN (
                'INTENT',
                'SEND',
                'VERIFY'
            )
        ),

    scope_type TEXT NOT NULL

        CHECK (
            scope_type IN (
                'OWNER',
                'IP'
            )
        ),

    scope_digest TEXT NOT NULL

        CHECK (
            scope_digest ~ '^[a-f0-9]{64}$'
        ),

    window_started_at TIMESTAMPTZ NOT NULL,

    request_count INTEGER NOT NULL

        CHECK (request_count >= 1),

    PRIMARY KEY (
        operation,
        scope_type,
        scope_digest
    )
);

REVOKE ALL ON TABLE
    public.paisarule_remote_logout_challenges,
    public.paisarule_remote_logout_intents,
    public.paisarule_remote_logout_rate_limits
FROM PUBLIC;



-- PAISARULE R78
-- Exact recovery intent and session binding.

ALTER TABLE public.paisarule_remote_logout_intents

    ADD COLUMN recipient_digest TEXT NOT NULL
        CHECK (
            recipient_digest ~ '^[a-f0-9]{64}$'
        ),

    ADD COLUMN credential_binding_digest TEXT NOT NULL
        CHECK (
            credential_binding_digest ~ '^[a-f0-9]{64}$'
        ),

    ADD CONSTRAINT pr_remote_intent_scope_unique
        UNIQUE (
            intent_id,
            owner_id,
            business_id,
            branch_id,
            target_session_id,
            recipient_digest
        );

ALTER TABLE public.paisarule_remote_logout_challenges

    ADD COLUMN intent_id UUID NOT NULL,

    ADD CONSTRAINT pr_remote_challenge_intent_fk
        FOREIGN KEY (
            intent_id,
            owner_id,
            business_id,
            branch_id,
            target_session_id,
            recipient_digest
        )
        REFERENCES public.paisarule_remote_logout_intents (
            intent_id,
            owner_id,
            business_id,
            branch_id,
            target_session_id,
            recipient_digest
        )
        ON DELETE RESTRICT;

CREATE INDEX pr_remote_challenge_intent_idx
ON public.paisarule_remote_logout_challenges
    (intent_id);

COMMIT;
