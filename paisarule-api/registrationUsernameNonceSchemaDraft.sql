-- PAISARULE Username Ingress Nonce Store V2
-- DRAFT ONLY. Never automatically apply in production.
--
-- This table provides atomic single-use nonce authority.
-- No raw IP address, signature or request body is stored.

CREATE TABLE IF NOT EXISTS
  public.paisarule_username_ingress_nonces (
    nonce_key BYTEA PRIMARY KEY,
    consumed_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,

    CONSTRAINT paisarule_ingress_nonce_key_length_chk
      CHECK (octet_length(nonce_key) = 32),

    CONSTRAINT paisarule_ingress_nonce_expiry_chk
      CHECK (expires_at > consumed_at)
  );

CREATE INDEX IF NOT EXISTS
  paisarule_ingress_nonce_expiry_idx
ON public.paisarule_username_ingress_nonces
  (expires_at);

-- IMPORTANT:
-- Expired rows must be retained until their expiry.
-- Future cleanup must use database clock_timestamp().
-- Do not drop or truncate the table during live traffic.
-- This draft is not a production migration.