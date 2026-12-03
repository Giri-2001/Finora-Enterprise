"use strict";

const crypto = require("node:crypto");
const {isIP} = require("node:net");

const LIMITS = Object.freeze({
  SETUP_TOKEN:5,
  SETUP_IP:30,
  LOGIN_USERNAME:10,
  LOGIN_IP:60
});

const SQL = `
WITH bucket AS (
  SELECT date_bin(
    INTERVAL '15 minutes',
    clock_timestamp(),
    TIMESTAMPTZ '2000-01-01 00:00:00+00'
  ) AS window_start
)
INSERT INTO public.paisarule_owner_auth_rate_limits
  (
    scope_type,
    subject_digest,
    window_start,
    hit_count,
    updated_at
  )
SELECT
  $1,
  $2,
  bucket.window_start,
  1,
  clock_timestamp()
FROM bucket
ON CONFLICT (
  scope_type,
  subject_digest,
  window_start
)
DO UPDATE SET
  hit_count =
    public.paisarule_owner_auth_rate_limits.hit_count + 1,
  updated_at = clock_timestamp()
WHERE
  public.paisarule_owner_auth_rate_limits.hit_count < $3
RETURNING hit_count
`;

function normalizeIp(value) {

  if (
    typeof value !== "string" ||
    value.length > 45 ||
    !isIP(value)
  ) {
    return null;
  }

  if (isIP(value) === 4) {
    return value;
  }

  try {

    const canonical = new URL(
      "http://[" + value + "]/"
    ).hostname.slice(1,-1).toLowerCase();

    const mapped =
      /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/
        .exec(canonical);

    if (mapped) {

      const a = parseInt(mapped[1],16);
      const b = parseInt(mapped[2],16);

      return [
        a >> 8,
        a & 255,
        b >> 8,
        b & 255
      ].join(".");
    }

    return canonical;

  } catch {
    return null;
  }
}

function normalizeSubject(scope,value) {

  if (scope === "SETUP_IP" ||
      scope === "LOGIN_IP") {

    return normalizeIp(value);
  }

  if (scope === "SETUP_TOKEN") {

    if (
      typeof value !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(value)
    ) {
      return null;
    }

    const bytes = Buffer.from(
      value,"base64url"
    );

    if (
      bytes.length !== 32 ||
      bytes.toString("base64url") !== value
    ) {
      return null;
    }

    return value;
  }

  if (scope === "LOGIN_USERNAME") {

    if (
      typeof value !== "string" ||
      value.length > 128
    ) {
      return null;
    }

    const normalized =
      value.trim().toLowerCase();

    if (
      !/^[a-z0-9._]{3,64}$/.test(normalized)
    ) {
      return null;
    }

    return normalized;
  }

  return null;
}

function createOwnerAuthRateLimitRepository({
  pool,
  assertDatabaseIdentity,
  rateSecretHex
} = {}) {

  if (
    !pool ||
    typeof pool.connect !== "function" ||
    typeof assertDatabaseIdentity !== "function"
  ) {
    throw Error("OWNER_AUTH_LIMIT_DEPENDENCIES_REQUIRED");
  }

  if (
    typeof rateSecretHex !== "string" ||
    !/^[a-fA-F0-9]{64}$/.test(rateSecretHex)
  ) {
    throw Error("PERSISTENT_RATE_SECRET_REQUIRED");
  }

  const key = Buffer.from(rateSecretHex,"hex");

  async function consume(scope,value) {

    if (
      !Object.hasOwn(LIMITS,scope)
    ) {
      return false;
    }

    const normalized =
      normalizeSubject(scope,value);

    if (!normalized) {
      return false;
    }

    const digest = crypto
      .createHmac("sha256",key)
      .update("PAISARULE-OWNER-AUTH-RL-V1\0")
      .update(scope)
      .update("\0")
      .update(normalized,"utf8")
      .digest();

    let client;
    let active = false;
    let discard = false;

    try {

      client = await pool.connect();

      await client.query("BEGIN");
      active = true;

      await assertDatabaseIdentity(client);

      await client.query(
        "SET LOCAL search_path = pg_catalog, public"
      );

      await client.query(
        "SET LOCAL lock_timeout = '3s'"
      );

      await client.query(
        "SET LOCAL statement_timeout = '5s'"
      );

      const result = await client.query(
        SQL,
        [scope,digest,LIMITS[scope]]
      );

      if (
        !result ||
        !Array.isArray(result.rows)
      ) {
        throw Error("INVALID_RATE_LIMIT_RESULT");
      }

      if (
        result.rowCount === 0 &&
        result.rows.length === 0
      ) {

        await client.query("ROLLBACK");
        active = false;

        return false;
      }

      if (
        result.rowCount !== 1 ||
        result.rows.length !== 1 ||
        !Number.isInteger(
          result.rows[0].hit_count
        ) ||
        result.rows[0].hit_count < 1 ||
        result.rows[0].hit_count > LIMITS[scope]
      ) {
        throw Error("INVALID_RATE_LIMIT_RESULT");
      }

      await client.query("COMMIT");
      active = false;

      return true;

    } catch {

      discard = true;

      if (client && active) {

        try {
          await client.query("ROLLBACK");
        } catch {}
      }

      throw Error("OWNER_AUTH_RATE_LIMIT_UNAVAILABLE");

    } finally {

      if (client) {
        try {
          client.release(
            discard ? true : undefined
          );
        } catch {}
      }
    }
  }

  return Object.freeze({

    // trustedIp must be supplied by verified ingress.
    // Never pass raw forwarded headers here.

    allowSetupIp:trustedIp =>
      consume("SETUP_IP",trustedIp),

    allowSetupToken:token =>
      consume("SETUP_TOKEN",token),

    allowLoginIp:trustedIp =>
      consume("LOGIN_IP",trustedIp),

    allowLoginUsername:username =>
      consume("LOGIN_USERNAME",username)

  });
}

module.exports = Object.freeze({
  LIMITS,
  createOwnerAuthRateLimitRepository
});