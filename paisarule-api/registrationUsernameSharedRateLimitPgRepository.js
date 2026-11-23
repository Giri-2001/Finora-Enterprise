"use strict";

const { createHash } = require("node:crypto");

const GLOBAL_LIMIT = 300;
const PEER_LIMIT = 20;
const RETRY_SECONDS = 60;

// Dedicated advisory transaction lock namespace.
// This serializes quota decisions across API instances.
// Database-side enforcement is NOT yet integration-tested.
const LOCK_SQL =
  "SELECT pg_advisory_xact_lock(1835099971, 1431191553)";

const WINDOW_SQL =
  "SELECT date_trunc('minute', clock_timestamp()) AS window_start";

const INCREMENT_SQL = `
INSERT INTO public.paisarule_username_rate_limit_windows
  (scope, subject_digest, window_start, hit_count)
VALUES ($1, $2, $3, 1)
ON CONFLICT (scope, subject_digest, window_start)
DO UPDATE SET
  hit_count =
    public.paisarule_username_rate_limit_windows.hit_count + 1,
  updated_at = clock_timestamp()
WHERE
  public.paisarule_username_rate_limit_windows.hit_count < $4
RETURNING hit_count
`;

const GLOBAL_DIGEST = createHash("sha256")
  .update("PAISARULE_USERNAME_GLOBAL_V1")
  .digest();

function unavailable() {
  return Object.freeze({
    allowed: false,
    reason: "SHARED_LIMIT_UNAVAILABLE",
    retryAfterSeconds: 0
  });
}

function rateLimited() {
  return Object.freeze({
    allowed: false,
    reason: "RATE_LIMITED",
    retryAfterSeconds: RETRY_SECONDS
  });
}

function allowed() {
  return Object.freeze({
    allowed: true,
    reason: null,
    retryAfterSeconds: 0
  });
}

function validResult(result) {
  return Boolean(
    result &&
    Array.isArray(result.rows) &&
    result.rows.length <= 1 &&
    (
      result.rows.length === 0 ||
      (
        result.rows[0] &&
        Number.isInteger(
          Number(result.rows[0].hit_count)
        ) &&
        Number(result.rows[0].hit_count) >= 1
      )
    )
  );
}

function createSharedUsernamePgLimiter(options) {
  if (
    !options ||
    !options.pool ||
    typeof options.pool.connect !== "function"
  ) {
    throw new TypeError("TRUSTED_PG_POOL_REQUIRED");
  }

  const pool = options.pool;

  async function checkAndConsume(peerDigest) {
    // Identity derivation is deliberately separate.
    // The caller must later supply a trusted HMAC digest.
    if (
      !Buffer.isBuffer(peerDigest) ||
      peerDigest.length !== 32
    ) {
      return unavailable();
    }

    let client;
    let begun = false;
    let completed = false;

    try {
      client = await pool.connect();

      if (
        !client ||
        typeof client.query !== "function" ||
        typeof client.release !== "function"
      ) {
        return unavailable();
      }

      await client.query("BEGIN");
      begun = true;

      // One global lock coordinates all API instances.
      await client.query(LOCK_SQL);

      // Database time, not device/application time.
      const windowResult = await client.query(WINDOW_SQL);

      if (
        !windowResult ||
        !Array.isArray(windowResult.rows) ||
        windowResult.rows.length !== 1 ||
        !(windowResult.rows[0].window_start instanceof Date) ||
        !Number.isFinite(
          windowResult.rows[0].window_start.getTime()
        )
      ) {
        return unavailable();
      }

      const windowStart = windowResult.rows[0].window_start;

      const globalResult = await client.query({
        text: INCREMENT_SQL,
        values: [
          "GLOBAL",
          GLOBAL_DIGEST,
          windowStart,
          GLOBAL_LIMIT
        ]
      });

      if (!validResult(globalResult)) {
        return unavailable();
      }

      if (globalResult.rows.length === 0) {
        return rateLimited();
      }

      const peerResult = await client.query({
        text: INCREMENT_SQL,
        values: [
          "PEER",
          peerDigest,
          windowStart,
          PEER_LIMIT
        ]
      });

      if (!validResult(peerResult)) {
        return unavailable();
      }

      if (peerResult.rows.length === 0) {
        // finally rolls back the global increment too.
        return rateLimited();
      }

      await client.query("COMMIT");
      completed = true;
      return allowed();
    } catch (_) {
      return unavailable();
    } finally {
      if (client) {
        if (begun && !completed) {
          try {
            await client.query("ROLLBACK");
          } catch (_) {
            // A broken transaction must never be
            // released back as a reusable healthy client.
            try {
              client.release(new Error("ROLLBACK_FAILED"));
              client = null;
            } catch (_) {
              client = null;
            }
          }
        }

        if (client) {
          try {
            client.release();
          } catch (_) {
            // Connection cleanup failure is not allowed
            // to throw into HTTP response construction.
          }
        }
      }
    }
  }

  return Object.freeze({ checkAndConsume });
}

module.exports = {
  createSharedUsernamePgLimiter
};