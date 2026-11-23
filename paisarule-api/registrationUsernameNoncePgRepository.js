"use strict";

const TABLE =
  "public.paisarule_username_ingress_nonces";

const CONSUME_SQL = `
  WITH stamp AS (
    SELECT clock_timestamp() AS ts
  )
  INSERT INTO ${TABLE}
    (nonce_key, consumed_at, expires_at)
  SELECT
    decode($1::text, 'hex'),
    stamp.ts,
    stamp.ts + ($2::integer * INTERVAL '1 second')
  FROM stamp
  ON CONFLICT (nonce_key) DO NOTHING
  RETURNING 1 AS consumed
`;

function createUsernameNoncePgRepository(options) {
  if (
    !options ||
    !options.pool ||
    typeof options.pool.query !== "function"
  ) {
    throw new TypeError("PG_POOL_REQUIRED");
  }

  const pool = options.pool;

  async function consumeOnce(nonceKey, ttlSeconds) {
    // V2 verifier supplies an HMAC-derived 64-character
    // hex key and a 90-second retention request.
    // Do not accept a shorter TTL.
    if (
      typeof nonceKey !== "string" ||
      !/^[0-9a-f]{64}$/.test(nonceKey) ||
      !Number.isInteger(ttlSeconds) ||
      ttlSeconds < 90 ||
      ttlSeconds > 300
    ) {
      return false;
    }

    try {
      // A single INSERT is atomic across all API replicas.
      // The primary key prevents concurrent reuse.
      // The database clock, not the API clock, sets expiry.
      const result = await pool.query(
        CONSUME_SQL,
        [nonceKey, ttlSeconds]
      );

      if (
        !result ||
        !Array.isArray(result.rows) ||
        !Number.isInteger(result.rowCount)
      ) {
        return false;
      }

      if (result.rowCount === 0) {
        return false;
      }

      return (
        result.rowCount === 1 &&
        result.rows.length === 1 &&
        result.rows[0].consumed === 1
      );
    } catch (_) {
      // No memory fallback; never authorize on PG failure.
      return false;
    }
  }

  return Object.freeze({ consumeOnce });
}

module.exports = {
  createUsernameNoncePgRepository
};