"use strict";

// PAISARULE R481 E2
// Username security housekeeping only.
// No owner reservations or business-data operations.

const BATCH_SIZE = 1000;
const NONCE_GRACE_SECONDS = 600;
const RATE_RETENTION_HOURS = 24;
const INTERVAL_MS = 300000;

const LOCK_SQL =
  "SELECT pg_try_advisory_xact_lock(1835099971, 1431191554) AS acquired";

const NONCE_SQL = `
  WITH expired AS (
    SELECT nonce_key
    FROM public.paisarule_username_ingress_nonces
    WHERE expires_at <
      clock_timestamp() - ($1::integer * INTERVAL '1 second')
    ORDER BY expires_at, nonce_key
    LIMIT $2::integer
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public.paisarule_username_ingress_nonces AS target
  USING expired
  WHERE target.nonce_key = expired.nonce_key
    AND target.expires_at <
      clock_timestamp() - ($1::integer * INTERVAL '1 second')
`;

const RATE_SQL = `
  WITH expired AS (
    SELECT scope, subject_digest, window_start
    FROM public.paisarule_username_rate_limit_windows
    WHERE window_start <
      clock_timestamp() - ($1::integer * INTERVAL '1 hour')
    ORDER BY window_start, scope, subject_digest
    LIMIT $2::integer
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public.paisarule_username_rate_limit_windows AS target
  USING expired
  WHERE target.scope = expired.scope
    AND target.subject_digest = expired.subject_digest
    AND target.window_start = expired.window_start
    AND target.window_start <
      clock_timestamp() - ($1::integer * INTERVAL '1 hour')
`;

function result(status, nonces = 0, windows = 0) {
  return Object.freeze({
    status,
    deletedNonces: nonces,
    deletedRateWindows: windows
  });
}

function validCount(queryResult) {

  return Boolean(
    queryResult &&
    Number.isInteger(queryResult.rowCount) &&
    queryResult.rowCount >= 0 &&
    queryResult.rowCount <= BATCH_SIZE
  );
}

function createUsernameSecurityRetention(options) {

  if (
    !options ||
    !options.pool ||
    typeof options.pool.connect !== "function"
  ) {
    throw new TypeError("TRUSTED_PG_POOL_REQUIRED");
  }

  const pool = options.pool;

  let running = false;

  async function runOnce() {

    if (running) {
      return result("BUSY");
    }

    running = true;

    let client = null;
    let begun = false;
    let completed = false;
    let discard = null;

    try {

      client = await pool.connect();

      await client.query("BEGIN");
      begun = true;

      await client.query(
        "SET LOCAL statement_timeout = '10s'"
      );

      await client.query(
        "SET LOCAL lock_timeout = '2s'"
      );

      const lock = await client.query(LOCK_SQL);

      if (
        !lock ||
        !Array.isArray(lock.rows) ||
        lock.rows.length !== 1 ||
        typeof lock.rows[0].acquired !== "boolean"
      ) {
        throw new Error("INVALID_CLEANUP_LOCK_RESULT");
      }

      if (lock.rows[0].acquired !== true) {

        await client.query("ROLLBACK");
        completed = true;

        return result("BUSY");
      }

      const nonceResult = await client.query({
        text: NONCE_SQL,
        values: [
          NONCE_GRACE_SECONDS,
          BATCH_SIZE
        ]
      });

      if (!validCount(nonceResult)) {
        throw new Error("INVALID_NONCE_DELETE_COUNT");
      }

      const rateResult = await client.query({
        text: RATE_SQL,
        values: [
          RATE_RETENTION_HOURS,
          BATCH_SIZE
        ]
      });

      if (!validCount(rateResult)) {
        throw new Error("INVALID_RATE_DELETE_COUNT");
      }

      await client.query("COMMIT");
      completed = true;

      return result(
        "COMPLETE",
        nonceResult.rowCount,
        rateResult.rowCount
      );

    } catch (_) {

      // A failed COMMIT can have an uncertain outcome.
      // Never claim successful deletion on an exception.
      discard = new Error("RETENTION_TRANSACTION_FAILED");

      return result("UNAVAILABLE");

    } finally {

      if (client) {

        if (begun && !completed) {

          try {
            await client.query("ROLLBACK");
          } catch (_) {
            discard = new Error("RETENTION_ROLLBACK_FAILED");
          }
        }

        try {
          if (discard) {
            client.release(discard);
          } else {
            client.release();
          }
        } catch (_) {}
      }

      running = false;
    }
  }

  return Object.freeze({ runOnce });
}

module.exports = Object.freeze({
  createUsernameSecurityRetention,
  INTERVAL_MS,
  BATCH_SIZE,
  NONCE_GRACE_SECONDS,
  RATE_RETENTION_HOURS
});