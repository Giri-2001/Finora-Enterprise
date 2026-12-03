"use strict";

// PAISARULE D521-R33
// Explicit bounded security retention operation.
// No timer, scheduler or automatic startup.

const BATCH_SIZE = 500;

const NONCE_SQL = `
WITH victims AS MATERIALIZED (

  SELECT nonce_key

  FROM public.paisarule_owner_auth_nonces

  WHERE expires_at <
    clock_timestamp() - INTERVAL '5 minutes'

  ORDER BY expires_at

  LIMIT $1::integer

  FOR UPDATE SKIP LOCKED

)

DELETE FROM public.paisarule_owner_auth_nonces n

USING victims v

WHERE n.nonce_key=v.nonce_key

  AND n.expires_at <
    clock_timestamp() - INTERVAL '5 minutes'
`;

const RATE_SQL = `
WITH victims AS MATERIALIZED (

  SELECT
    scope_type,
    subject_digest,
    window_start

  FROM public.paisarule_owner_auth_rate_limits

  WHERE window_start <
    clock_timestamp() - INTERVAL '24 hours'

  ORDER BY window_start

  LIMIT $1::integer

  FOR UPDATE SKIP LOCKED

)

DELETE FROM public.paisarule_owner_auth_rate_limits r

USING victims v

WHERE r.scope_type=v.scope_type

  AND r.subject_digest=v.subject_digest

  AND r.window_start=v.window_start

  AND r.window_start <
    clock_timestamp() - INTERVAL '24 hours'
`;

function createOwnerAuthSecurityRetention({
  pool,
  assertDatabaseIdentity
}={}) {

  if (
    !pool ||
    typeof pool.connect!=="function" ||
    typeof assertDatabaseIdentity!=="function"
  ) {
    throw Error("RETENTION_DEPENDENCIES_REQUIRED");
  }

  function count(result) {

    if (
      !result ||
      !Number.isInteger(result.rowCount) ||
      result.rowCount<0 ||
      result.rowCount>BATCH_SIZE
    ) {
      throw Error("INVALID_RETENTION_RESULT");
    }

    return result.rowCount;
  }

  async function runBatch() {

    let client;
    let transaction=false;
    let discard=false;

    try {

      client=await pool.connect();

      await client.query("BEGIN");

      transaction=true;

      await assertDatabaseIdentity(client);

      await client.query(
        "SET LOCAL search_path = pg_catalog, public"
      );

      await client.query(
        "SET LOCAL lock_timeout = '3s'"
      );

      await client.query(
        "SET LOCAL statement_timeout = '10s'"
      );

      const nonceDeleted=count(
        await client.query(
          NONCE_SQL,
          [BATCH_SIZE]
        )
      );

      const rateDeleted=count(
        await client.query(
          RATE_SQL,
          [BATCH_SIZE]
        )
      );

      await client.query("COMMIT");

      transaction=false;

      return Object.freeze({

        success:true,

        nonceDeleted,

        rateDeleted,

        morePossible:
          nonceDeleted===BATCH_SIZE ||
          rateDeleted===BATCH_SIZE

      });

    } catch {

      discard=true;

      if (client && transaction) {

        try {
          await client.query("ROLLBACK");
        } catch {}
      }

      throw Error(
        "OWNER_AUTH_RETENTION_UNAVAILABLE"
      );

    } finally {

      if (client) {

        client.release(
          discard ? true : undefined
        );
      }
    }
  }

  return Object.freeze({runBatch});
}

module.exports=Object.freeze({
  createOwnerAuthSecurityRetention
});