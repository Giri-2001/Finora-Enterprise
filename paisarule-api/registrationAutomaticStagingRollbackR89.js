"use strict";

const assert = require("node:assert/strict");
const { Client } = require("pg");

const {
  executeAutomaticRegistrationIntegration
} = require("./registrationAutomaticIntegration");

const TABLES = [
  "paisarule_approval_confirmation_deliveries",
  "paisarule_branches",
  "paisarule_businesses",
  "paisarule_otp_request_events",
  "paisarule_owner_credentials",
  "paisarule_owner_setup_invitations",
  "paisarule_owner_username_reservations",
  "paisarule_owner_welcome_outbox",
  "paisarule_registration_application_profiles",
  "paisarule_registration_applications",
  "paisarule_registration_intents",
  "paisarule_registration_otp",
  "paisarule_registration_otp_gmail_security"
];

const CONFIG = {
  host: "127.0.0.1",
  port: 55442,
  database: "paisarule_pg18_registration_staging",
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  ssl: false,
  connectionTimeoutMillis: 5000,
  query_timeout: 10000,
  application_name: "paisarule-r89-rollback-only"
};

function client() {
  return new Client(CONFIG);
}

async function verifyIdentity(db) {
  const result = await db.query(`
    SELECT current_database() AS database,
           inet_server_addr()::text AS address,
           inet_server_port() AS port,
           current_setting('server_version_num')::int AS version,
           current_setting('transaction_read_only') AS readonly
  `);

  const row = result.rows[0];

  assert.equal(
    row.database,
    "paisarule_pg18_registration_staging"
  );
  assert.equal(row.address, "127.0.0.1/32");
  assert.equal(row.port, 55442);
  assert.ok(row.version >= 180000);

  console.log("PASS: VERIFIED_LOCAL_STAGING_IDENTITY");
}

async function counts(db) {
  const result = {};

  for (const table of TABLES) {
    const value = await db.query(
      `SELECT count(*)::int AS n FROM public."${table}"`
    );
    result[table] = value.rows[0].n;
  }

  return result;
}

async function main() {
  assert.equal(process.env.DATABASE_URL, undefined);
  assert.equal(process.env.RAILWAY_PROJECT_ID, undefined);
  assert.equal(process.env.RAILWAY_ENVIRONMENT_ID, undefined);

  assert.ok(CONFIG.user);
  assert.ok(CONFIG.password);

  const db = client();
  let connected = false;

  try {
    await db.connect();
    connected = true;

    await verifyIdentity(db);

    const baseline = await counts(db);
    console.log("PASS: BASELINE_13_TABLES_CAPTURED");

    // Session setting affects this staging test connection only.
    await db.query("SET default_transaction_read_only = off");

    const state = {
      commitBlocked: 0,
      rollbackExecuted: 0,
      released: 0,
      tempInserted: 0
    };

    // Coordinator and callbacks only receive this wrapper.
    // Raw PostgreSQL COMMIT is never forwarded.
    const protectedClient = {
      async query(sql, params) {
        if (
          typeof sql === "string" &&
          sql.trim().toUpperCase() === "COMMIT"
        ) {
          state.commitBlocked++;

          await db.query("ROLLBACK");
          state.rollbackExecuted++;

          throw new Error("R89_COMMIT_INTENTIONALLY_BLOCKED");
        }

        if (
          typeof sql === "string" &&
          sql.trim().toUpperCase() === "ROLLBACK"
        ) {
          state.rollbackExecuted++;
        }

        return db.query(sql, params);
      },

      release() {
        state.released++;
      }
    };

    const pool = {
      async connect() {
        return protectedClient;
      }
    };

    const ID = "123e4567-e89b-42d3-a456-426614174000";

    const outcome =
      await executeAutomaticRegistrationIntegration({
        pool,
        finalSaveArgs: { registrationIntentId: ID },
        password: "R89TemporaryPassword123!",
        confirmPassword: "R89TemporaryPassword123!",

        async finalSave({ client, externalTransaction }) {
          assert.equal(externalTransaction, true);

          await client.query(`
            CREATE TEMP TABLE r89_rollback_probe (
              id integer PRIMARY KEY
            ) ON COMMIT DROP
          `);

          await client.query(
            "INSERT INTO r89_rollback_probe(id) VALUES (1)"
          );

          const checked = await client.query(
            "SELECT count(*)::int AS n FROM r89_rollback_probe"
          );

          assert.equal(checked.rows[0].n, 1);
          state.tempInserted++;

          return {
            status: "PENDING",
            registrationIntentId: ID,
            businessId: "123e4567-e89b-42d3-a456-426614174001",
            branchId: "123e4567-e89b-42d3-a456-426614174002"
          };
        },

        async insertOwnerCredentials({ client }) {
          assert.equal(client, protectedClient);
          return { status: "CREDENTIAL_INSERTED" };
        },

        async initializeSubscription({ client }) {
          assert.equal(client, protectedClient);
          return { status: "SUBSCRIPTION_ACCESS_LOCKED" };
        }
      });

    assert.equal(outcome.success, false);
    assert.equal(
      outcome.status,
      "REGISTRATION_FAILED_OR_UNCONFIRMED"
    );

    assert.equal(state.commitBlocked, 1);
    assert.ok(state.rollbackExecuted >= 1);
    assert.equal(state.released, 1);
    assert.equal(state.tempInserted, 1);

    console.log("PASS: REAL_POSTGRES_TRANSACTION_EXECUTED");
    console.log("PASS: COORDINATOR_COMMIT_BLOCKED");
    console.log("PASS: ROLLBACK_EXECUTED");
    console.log("PASS: REGISTRATION_SUCCESS_NOT_REPORTED");

    // The transaction-created temporary relation must vanish.
    const probe = await db.query(
      "SELECT to_regclass('pg_temp.r89_rollback_probe') AS relation"
    );

    assert.equal(probe.rows[0].relation, null);
    console.log("PASS: TEMP_TABLE_ROLLED_BACK");

    // Separate connection: verify persistent tables unchanged.
    const verifier = client();

    try {
      await verifier.connect();
      await verifyIdentity(verifier);

      const after = await counts(verifier);
      assert.deepEqual(after, baseline);

      console.log("PASS: FRESH_CONNECTION_13_TABLE_COUNTS_UNCHANGED");
    } finally {
      await verifier.end();
    }

    console.log("D515-R89 NODE_RESULT : PASS");

  } finally {
    if (connected) {
      try {
        await db.query("ROLLBACK");
      } catch (_) {
        // Final defensive cleanup.
      }
    }

    await db.end();
  }
}

main().catch(error => {
  console.error("D515-R89 NODE_RESULT : FAIL");
  console.error("CHECK=" + error.message);
  process.exitCode = 1;
});