"use strict";

// PAISARULE R481 G2
// Trusted HMAC-verified inputs only.
// Atomically consume quota and a single-use nonce.
// No business-data operations.

const { createHash } = require("node:crypto");

const GLOBAL_LIMIT = 300;
const PEER_LIMIT = 20;
const NONCE_TTL_SECONDS = 90;
const SIGNATURE_SKEW_SECONDS = 30;

const GLOBAL_DIGEST = createHash("sha256")
  .update("PAISARULE_USERNAME_GLOBAL_V1")
  .digest();

const LOCK_SQL =
  "SELECT pg_advisory_xact_lock(1835099971, 1431191553)";

const CLOCK_SQL = `
  WITH stamp AS (
    SELECT clock_timestamp() AS ts
  )
  SELECT
    date_trunc('minute', ts) AS window_start,
    floor(extract(epoch FROM ts))::bigint AS epoch_seconds
  FROM stamp
`;

const QUOTA_SQL = `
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

const REPLAY_SQL = `
  SELECT 1 AS consumed
  FROM public.paisarule_username_ingress_nonces
  WHERE nonce_key = decode($1::text, 'hex')
`;

const NONCE_SQL = `
  WITH stamp AS (
    SELECT clock_timestamp() AS ts
  )
  INSERT INTO public.paisarule_username_ingress_nonces
    (nonce_key, consumed_at, expires_at)
  SELECT
    decode($1::text, 'hex'),
    ts,
    ts + ($2::integer * INTERVAL '1 second')
  FROM stamp
  ON CONFLICT (nonce_key) DO NOTHING
  RETURNING 1 AS consumed
`;

function outcome(reason = null) {

  return Object.freeze({
    allowed: reason === null,
    reason,
    retryAfterSeconds:
      reason === "RATE_LIMITED" ? 60 : 0
  });
}

function unavailable() {
  return outcome("SHARED_ADMISSION_UNAVAILABLE");
}

function denied() {
  return outcome("USERNAME_INGRESS_DENIED");
}

function rateLimited() {
  return outcome("RATE_LIMITED");
}

function validRows(result) {

  return Boolean(
    result &&
    Array.isArray(result.rows) &&
    Number.isInteger(result.rowCount) &&
    result.rowCount === result.rows.length &&
    result.rowCount >= 0 &&
    result.rowCount <= 1
  );
}

function validQuota(result,limit) {

  if (!validRows(result)) return false;

  if (result.rowCount === 0) return true;

  const value = result.rows[0]?.hit_count;

  return (
    Number.isInteger(value) &&
    value >= 1 &&
    value <= limit
  );
}

function createUsernameAtomicAdmission(options) {

  if (
    !options ||
    !options.pool ||
    typeof options.pool.connect !== "function"
  ) {
    throw new TypeError("TRUSTED_PG_POOL_REQUIRED");
  }

  const pool = options.pool;

  async function admit(input) {

    if (
      !input ||
      !Buffer.isBuffer(input.peerDigest) ||
      input.peerDigest.length !== 32 ||
      typeof input.nonceKey !== "string" ||
      !/^[0-9a-f]{64}$/.test(input.nonceKey) ||
      !Number.isSafeInteger(input.signedTimestamp) ||
      input.signedTimestamp <= 0
    ) {
      return denied();
    }

    const peerDigest = Buffer.from(input.peerDigest);
    const nonceKey = input.nonceKey;
    const signedTimestamp = input.signedTimestamp;

    let client = null;
    let begun = false;
    let committed = false;
    let discard = null;

    try {

      client = await pool.connect();

      await client.query("BEGIN");
      begun = true;

      await client.query(
        "SET LOCAL statement_timeout = '5s'"
      );

      await client.query(
        "SET LOCAL lock_timeout = '2s'"
      );

      await client.query(
        "SET LOCAL idle_in_transaction_session_timeout = '10s'"
      );

      await client.query(LOCK_SQL);

      // Recheck signature freshness after lock acquisition
      // using PostgreSQL time, not the device clock.

      const stamp = await client.query(CLOCK_SQL);

      if (
        !stamp ||
        !Array.isArray(stamp.rows) ||
        stamp.rows.length !== 1
      ) {
        return unavailable();
      }

      const windowStart = stamp.rows[0].window_start;

      const epoch =
        Number(stamp.rows[0].epoch_seconds);

      if (
        !(windowStart instanceof Date) ||
        !Number.isFinite(windowStart.getTime()) ||
        !Number.isSafeInteger(epoch) ||
        epoch <= 0 ||
        windowStart.getTime() !==
          Math.floor(epoch / 60) * 60000
      ) {
        return unavailable();
      }

      if (
        Math.abs(epoch - signedTimestamp) >
        SIGNATURE_SKEW_SECONDS
      ) {
        return denied();
      }

      // Existing committed nonce must not consume quota.

      const replay = await client.query({
        text: REPLAY_SQL,
        values: [nonceKey]
      });

      if (!validRows(replay)) {
        return unavailable();
      }

      if (replay.rowCount === 1) {

        if (replay.rows[0]?.consumed !== 1) {
          return unavailable();
        }

        return denied();
      }

      const global = await client.query({
        text: QUOTA_SQL,
        values: [
          "GLOBAL",
          GLOBAL_DIGEST,
          windowStart,
          GLOBAL_LIMIT
        ]
      });

      if (!validQuota(global,GLOBAL_LIMIT)) {
        return unavailable();
      }

      if (global.rowCount === 0) {
        return rateLimited();
      }

      const peer = await client.query({
        text: QUOTA_SQL,
        values: [
          "PEER",
          peerDigest,
          windowStart,
          PEER_LIMIT
        ]
      });

      if (!validQuota(peer,PEER_LIMIT)) {
        return unavailable();
      }

      if (peer.rowCount === 0) {

        // Global increment must also be rolled back.
        return rateLimited();
      }

      const nonce = await client.query({
        text: NONCE_SQL,
        values: [
          nonceKey,
          NONCE_TTL_SECONDS
        ]
      });

      if (!validRows(nonce)) {
        return unavailable();
      }

      if (nonce.rowCount === 0) {

        // Concurrent nonce conflict rolls back both quotas.
        return denied();
      }

      if (nonce.rows[0]?.consumed !== 1) {
        return unavailable();
      }

      // A second database-clock freshness check prevents
      // a delayed transaction from admitting stale input.

      const finalStamp = await client.query(
        "SELECT floor(extract(epoch FROM clock_timestamp()))::bigint AS epoch_seconds"
      );

      if (
        !finalStamp ||
        !Array.isArray(finalStamp.rows) ||
        finalStamp.rows.length !== 1
      ) {
        return unavailable();
      }

      const finalEpoch =
        Number(finalStamp.rows[0].epoch_seconds);

      if (
        !Number.isSafeInteger(finalEpoch) ||
        finalEpoch <= 0 ||
        finalEpoch < epoch
      ) {
        return unavailable();
      }

      if (
        Math.abs(finalEpoch - signedTimestamp) >
        SIGNATURE_SKEW_SECONDS
      ) {
        return denied();
      }

      await client.query("COMMIT");
      committed = true;

      return outcome();

    } catch (_) {

      // COMMIT failure may have an uncertain outcome.
      // Never authorize on any database exception.

      discard = new Error("ADMISSION_TRANSACTION_FAILED");

      return unavailable();

    } finally {

      if (client) {

        if (begun && !committed) {

          try {

            await client.query("ROLLBACK");

          } catch (_) {

            discard = new Error(
              "ADMISSION_ROLLBACK_FAILED"
            );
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
    }
  }

  return Object.freeze({ admit });
}

module.exports = Object.freeze({
  createUsernameAtomicAdmission
});