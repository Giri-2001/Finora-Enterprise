"use strict";

// PAISARULE D521-R29
// PostgreSQL atomic freshness and replay admission.
// No application or device clock fallback.

const MAX_CLOCK_SKEW_SECONDS = 30;
const NONCE_TTL_SECONDS = 90;

const ADMIT_SQL = `
WITH db_clock AS MATERIALIZED (

  SELECT clock_timestamp() AS server_now

),

fresh_request AS (

  SELECT server_now

  FROM db_clock

  WHERE abs(
    floor(extract(epoch FROM server_now)) -
    $2::bigint
  ) <= 30

)

INSERT INTO public.paisarule_owner_auth_nonces (

  nonce_key,
  consumed_at,
  expires_at

)

SELECT

  decode($1::text,'hex'),

  server_now,

  server_now + INTERVAL '90 seconds'

FROM fresh_request

ON CONFLICT (nonce_key) DO NOTHING

RETURNING 1 AS admitted
`;

function createLoanNonceRepository({

  pool,

  assertDatabaseIdentity

} = {}) {

  if (
    !pool ||
    typeof pool.connect !== "function" ||
    typeof assertDatabaseIdentity !== "function"
  ) {

    throw Error(
      "OWNER_NONCE_DATABASE_DEPENDENCIES_REQUIRED"
    );
  }

  async function admit({

    nonceKey,

    signedTimestamp,

    maxClockSkewSeconds,

    ttlSeconds

  } = {}) {

    if (

      typeof nonceKey !== "string" ||

      !/^[a-f0-9]{64}$/.test(nonceKey) ||

      !Number.isSafeInteger(signedTimestamp) ||

      signedTimestamp < 1000000000 ||

      signedTimestamp > 9999999999 ||

      maxClockSkewSeconds !==
        MAX_CLOCK_SKEW_SECONDS ||

      ttlSeconds !== NONCE_TTL_SECONDS

    ) {

      return false;
    }

    let client;

    let transaction = false;

    let discard = false;

    try {

      client = await pool.connect();

      await client.query("BEGIN");

      transaction = true;

      const identity=await assertDatabaseIdentity(client);

      if(identity!==true && identity!==undefined){

        throw Error("LOAN_NONCE_DATABASE_IDENTITY_DENIED");
      }

      await client.query(
        "SET LOCAL search_path = pg_catalog, public"
      );

      await client.query(
        "SET LOCAL lock_timeout = '3s'"
      );

      await client.query(
        "SET LOCAL statement_timeout = '5s'"
      );

      // Freshness and uniqueness are evaluated
      // together in one atomic database statement.

      const result = await client.query(

        ADMIT_SQL,

        [
          nonceKey,
          signedTimestamp
        ]
      );

      if (
        !result ||
        !Array.isArray(result.rows)
      ) {

        throw Error(
          "INVALID_NONCE_ADMISSION_RESULT"
        );
      }

      if (

        result.rowCount === 0 &&

        result.rows.length === 0

      ) {

        await client.query("ROLLBACK");

        transaction = false;

        return false;
      }

      if (

        result.rowCount !== 1 ||

        result.rows.length !== 1 ||

        result.rows[0]?.admitted !== 1

      ) {

        throw Error(
          "AMBIGUOUS_NONCE_ADMISSION_RESULT"
        );
      }

      const committed=await client.query("COMMIT");

      if(committed?.command!=="COMMIT"){

        throw Error("LOAN_NONCE_COMMIT_NOT_CONFIRMED");
      }

      transaction = false;

      // Never authorize before confirmed commit.

      return true;

    } catch {

      discard = true;

      if (client && transaction) {

        try {

          await client.query("ROLLBACK");

        } catch {}
      }

      return false;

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
    admit
  });
}

module.exports = Object.freeze({

  createLoanNonceRepository

});