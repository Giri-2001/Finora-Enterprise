"use strict";

const { createHmac } = require("node:crypto");
const { isIP } = require("node:net");

const LIMITS = Object.freeze({
  GMAIL: 5,
  IP: 30
});

const SQL = `
WITH bucket AS (
  SELECT date_bin(
    INTERVAL '15 minutes',
    clock_timestamp(),
    TIMESTAMPTZ '2000-01-01 00:00:00+00'
  ) AS window_start
)
INSERT INTO paisarule_registration_intent_rate_limits (
  scope_type,
  scope_hash,
  window_start,
  hit_count
)
SELECT $1, $2, bucket.window_start, 1
FROM bucket
ON CONFLICT (scope_type, scope_hash, window_start)
DO UPDATE SET
  hit_count =
    paisarule_registration_intent_rate_limits.hit_count + 1
WHERE
  paisarule_registration_intent_rate_limits.hit_count < $3
RETURNING hit_count`;

function digest(secret, kind, value) {
  return createHmac("sha256", secret)
    .update("paisarule-intent-rate-v1\0")
    .update(kind)
    .update("\0")
    .update(value)
    .digest("hex");
}

function normalizeIp(value) {
  if (typeof value !== "string" ||
      value.length < 3 ||
      value.length > 45 ||
      !isIP(value)) {
    return null;
  }

  if (isIP(value) === 4) {
    return value;
  }

  // WHATWG URL canonicalizes IPv6 spelling.
  try {
    const hostname =
      new URL("http://[" + value + "]/").hostname;

    return hostname.slice(1, -1);
  } catch {
    return null;
  }
}

/*
 * PostgreSQL-backed intent rate limiter.
 *
 * The caller supplies a trusted ingress peer IP.
 * Never use raw client JSON or unverified forwarded headers.
 *
 * This provider owns one DB transaction for both scopes:
 * GMAIL first, IP second. Denial rolls both back.
 *
 * It does not create registration intents, send OTP,
 * or expose HTTP routes.
 *
 * Requires registrationIntentRateLimitSchemaDraft.sql
 * to be migrated separately after review.
 */
function createRegistrationIntentRateLimiter(options) {
  if (!options ||
      !options.pool ||
      typeof options.pool.connect !== "function") {
    throw new TypeError("PG_POOL_REQUIRED");
  }

  if (typeof options.rateSecret !== "string" ||
      Buffer.byteLength(options.rateSecret, "utf8") < 32) {
    throw new TypeError("STRONG_RATE_SECRET_REQUIRED");
  }

  const pool = options.pool;
  const rateSecret = options.rateSecret;

  async function reserveRateLimit({ email, trustedIp } = {}) {
    if (typeof email !== "string") {
      return { status: "INVALID_SCOPE" };
    }

    const gmail = email.trim().toLowerCase();
    const ip = normalizeIp(trustedIp);

    if (!/^[a-z0-9._%+-]+@gmail\.com$/.test(gmail) ||
        gmail.length > 254 ||
        !ip) {
      return { status: "INVALID_SCOPE" };
    }

    const gmailHash = digest(rateSecret, "gmail", gmail);
    const ipHash = digest(rateSecret, "ip", ip);

    let client;
    let open = false;

    try {
      client = await pool.connect();

      if (!client ||
          typeof client.query !== "function" ||
          typeof client.release !== "function") {
        throw new Error("INVALID_PG_CLIENT");
      }

      await client.query("BEGIN");
      open = true;

      for (const item of [
        ["GMAIL", gmailHash, LIMITS.GMAIL],
        ["IP", ipHash, LIMITS.IP]
      ]) {
        const result = await client.query(SQL, item);

        if (!result ||
            !Number.isInteger(result.rowCount) ||
            !Array.isArray(result.rows)) {
          throw new Error("INVALID_RATE_LIMIT_RESULT");
        }

        if (result.rowCount === 0 &&
            result.rows.length === 0) {
          await client.query("ROLLBACK");
          open = false;

          return { status: "DENIED" };
        }

        if (result.rowCount !== 1 ||
            result.rows.length !== 1 ||
            !Number.isInteger(Number(result.rows[0].hit_count)) ||
            Number(result.rows[0].hit_count) < 1 ||
            Number(result.rows[0].hit_count) > item[2]) {
          throw new Error("INVALID_RATE_LIMIT_RESULT");
        }
      }

      await client.query("COMMIT");
      open = false;

      return { status: "ALLOWED" };
    } catch (error) {
      if (open && client) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // Preserve original failure.
        }
      }

      throw error;
    } finally {
      if (client && typeof client.release === "function") {
        try {
          client.release();
        } catch {
          // Never reveal internal DB details.
        }
      }
    }
  }

  return Object.freeze({ reserveRateLimit });
}

module.exports = Object.freeze({
  createRegistrationIntentRateLimiter
});