"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const TARGET = "paisarule_d515_http_disposable";

function verifyLocalTarget(connectionString) {
  assert.equal(typeof connectionString, "string");

  const parsed = new URL(connectionString);

  assert.equal(parsed.protocol, "postgresql:");
  assert.equal(parsed.hostname, "127.0.0.1");
  assert.equal(parsed.port, "55442");
  assert.equal(parsed.pathname, "/" + TARGET);
  assert.equal(parsed.username, "postgres");
  assert.equal(parsed.search, "");
  assert.equal(parsed.hash, "");

  return true;
}

function createProtectedPool(realPool, fixture) {
  assert.ok(realPool);
  assert.equal(typeof realPool.connect, "function");
  assert.equal(typeof fixture, "function");

  return {
    async query() {
      throw new Error("R126_DIRECT_POOL_QUERY_BLOCKED");
    },

    async connect() {
      const realClient = await realPool.connect();
      let active = false;
      let released = false;

      return {
        async query(sql, params) {
          assert.equal(typeof sql, "string");
          assert.equal(released, false);

          const command = sql.trim().toUpperCase();

          if (command === "BEGIN") {
            assert.equal(active, false);

            await realClient.query("BEGIN");
            active = true;

            try {
              await fixture(realClient);
            } catch (error) {
              try {
                await realClient.query("ROLLBACK");
                active = false;
              } catch (_) {
                // Keep the connection marked unsafe.
              }
              throw error;
            }

            return { rows: [], rowCount: null };
          }

          if (command === "COMMIT") {
            assert.equal(active, true);

            try {
              await realClient.query("ROLLBACK");
              active = false;
            } catch (_) {
              throw new Error("R126_ROLLBACK_UNCONFIRMED");
            }

            throw new Error("R126_COMMIT_FORCIBLY_BLOCKED");
          }

          if (command === "ROLLBACK") {
            assert.equal(active, true);
            const result = await realClient.query("ROLLBACK");
            active = false;
            return result;
          }

          assert.equal(active, true);

          // The fixture and registration operations would
          // share the same underlying PostgreSQL client.
          return realClient.query(sql, params);
        },

        release() {
          assert.equal(released, false);
          released = true;

          // If rollback is uncertain, destroy this connection.
          realClient.release(active);
        }
      };
    },

    async end() {
      return realPool.end();
    }
  };
}

test("R126 accepts only exact disposable connection", () => {
  const allowed =
    "postgresql://postgres:placeholder@" +
    "127.0.0.1:55442/" + TARGET;

  assert.equal(verifyLocalTarget(allowed), true);

  const blocked = [
    "postgresql://postgres:x@127.0.0.1:55442/" +
      "paisarule_pg18_registration_staging",
    "postgresql://postgres:x@localhost:55442/" + TARGET,
    "postgresql://postgres:x@127.0.0.1:5432/" + TARGET,
    "postgresql://postgres:x@external.example:55442/" + TARGET,
    "postgresql://postgres:x@127.0.0.1:55442/" +
      TARGET + "?sslmode=require"
  ];

  for (const url of blocked) {
    assert.throws(() => verifyLocalTarget(url));
  }

  console.log("PASS: EXACT_DISPOSABLE_ALLOWLIST");
});

test("R126 intercepts COMMIT and rolls back", async () => {
  const commands = [];
  let released = false;
  let destroyed = false;
  let fixtureCount = 0;

  const realClient = {
    async query(sql) {
      commands.push(sql.trim().toUpperCase());
      return { rows: [], rowCount: 0 };
    },
    release(destroy) {
      released = true;
      destroyed = destroy === true;
    }
  };

  const fakeDriverPool = {
    async connect() {
      return realClient;
    },
    async end() {
      return undefined;
    }
  };

  const pool = createProtectedPool(
    fakeDriverPool,
    async client => {
      fixtureCount++;
      await client.query("INSERT_FIXTURE_TEST_ONLY");
    }
  );

  await assert.rejects(
    () => pool.query("SELECT 1"),
    /R126_DIRECT_POOL_QUERY_BLOCKED/
  );

  const client = await pool.connect();

  await client.query("BEGIN");
  await client.query("REGISTRATION_SQL_TEST_ONLY");

  await assert.rejects(
    () => client.query("COMMIT"),
    /R126_COMMIT_FORCIBLY_BLOCKED/
  );

  // Coordinator catch may issue another rollback.
  // For this contract, COMMIT interception has already
  // completed the rollback.
  client.release();
  await pool.end();

  assert.equal(fixtureCount, 1);
  assert.equal(released, true);
  assert.equal(destroyed, false);

  assert.deepEqual(commands, [
    "BEGIN",
    "INSERT_FIXTURE_TEST_ONLY",
    "REGISTRATION_SQL_TEST_ONLY",
    "ROLLBACK"
  ]);

  assert.equal(commands.includes("COMMIT"), false);

  console.log("PASS: FIXTURE_SHARES_TRANSACTION");
  console.log("PASS: COMMIT_NOT_FORWARDED");
  console.log("PASS: ROLLBACK_FORWARDED");
  console.log("PASS: CLIENT_RELEASED");
});

test("R126 uncertain transaction destroys client", async () => {
  let destroyed = false;

  const fakeDriverPool = {
    async connect() {
      return {
        async query(sql) {
          const command = sql.trim().toUpperCase();

          if (command === "ROLLBACK") {
            throw new Error("SIMULATED_ROLLBACK_FAILURE");
          }

          return { rows: [], rowCount: 0 };
        },
        release(force) {
          destroyed = force === true;
        }
      };
    },
    async end() {}
  };

  const pool = createProtectedPool(
    fakeDriverPool,
    async () => {}
  );

  const client = await pool.connect();
  await client.query("BEGIN");

  await assert.rejects(
    () => client.query("COMMIT"),
    /R126_ROLLBACK_UNCONFIRMED/
  );

  client.release();

  assert.equal(destroyed, true);

  console.log("PASS: UNCERTAIN_CONNECTION_DESTROYED");
});

test("R126 fixture failure rolls back", async () => {
  const commands = [];
  let destroyed = false;

  const driver = {
    async connect() {
      return {
        async query(sql) {
          commands.push(sql);
          return { rows: [], rowCount: 0 };
        },
        release(force) {
          destroyed = force === true;
        }
      };
    },
    async end() {}
  };

  const pool = createProtectedPool(
    driver,
    async () => {
      throw new Error("SIMULATED_FIXTURE_FAILURE");
    }
  );

  const client = await pool.connect();

  await assert.rejects(
    () => client.query("BEGIN"),
    /SIMULATED_FIXTURE_FAILURE/
  );

  client.release();

  assert.deepEqual(commands, ["BEGIN", "ROLLBACK"]);
  assert.equal(destroyed, false);

  console.log("PASS: FIXTURE_FAILURE_ROLLBACK");
});