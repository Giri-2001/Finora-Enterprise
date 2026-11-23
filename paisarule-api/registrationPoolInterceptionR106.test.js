"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const Module = require("node:module");

test("R106 protected Pool contract", async () => {
  const originalLoad = Module._load;

  const state = {
    poolCreated: 0,
    connectCalled: 0,
    directQueryBlocked: 0,
    begin: 0,
    rollback: 0,
    commitBlocked: 0,
    released: 0,
    closed: 0
  };

  class ProtectedPool {
    constructor(config) {
      assert.equal(config.host, "127.0.0.1");
      assert.equal(config.port, 55442);
      assert.equal(
        config.database,
        "paisarule_pg18_registration_staging"
      );

      state.poolCreated++;
    }

    async connect() {
      state.connectCalled++;

      let active = false;

      return {
        async query(sql) {
          assert.equal(typeof sql, "string");

          const command = sql.trim().toUpperCase();

          if (command === "BEGIN") {
            assert.equal(active, false);
            active = true;
            state.begin++;
            return { rows: [], rowCount: null };
          }

          if (command === "ROLLBACK") {
            assert.equal(active, true);
            active = false;
            state.rollback++;
            return { rows: [], rowCount: null };
          }

          if (command === "COMMIT") {
            state.commitBlocked++;

            // Never forward a COMMIT to a real driver.
            throw new Error("R106_COMMIT_FORBIDDEN");
          }

          assert.equal(active, true);

          // Force the coordinator to handle SQL failure.
          throw new Error("R106_SQL_BLOCKED");
        },

        release() {
          assert.equal(active, false);
          state.released++;
        }
      };
    }

    async query() {
      state.directQueryBlocked++;
      throw new Error("R106_DIRECT_POOL_QUERY_FORBIDDEN");
    }

    async end() {
      state.closed++;
    }
  }

  Module._load = function(request, parent, isMain) {
    if (request === "pg") {
      return { Pool: ProtectedPool };
    }

    return originalLoad.apply(this, arguments);
  };

  let pg;

  try {
    pg = require("pg");

    assert.equal(pg.Pool, ProtectedPool);
  } finally {
    Module._load = originalLoad;
  }

  const pool = new pg.Pool({
    host: "127.0.0.1",
    port: 55442,
    database: "paisarule_pg18_registration_staging"
  });

  assert.equal(state.poolCreated, 1);
  console.log("PASS: PG_POOL_CONSTRUCTOR_INTERCEPTED");

  await assert.rejects(
    () => pool.query("SELECT 1"),
    /R106_DIRECT_POOL_QUERY_FORBIDDEN/
  );

  assert.equal(state.directQueryBlocked, 1);
  console.log("PASS: DIRECT_POOL_QUERY_BLOCKED");

  const client = await pool.connect();

  await client.query("BEGIN");

  await assert.rejects(
    () => client.query("SELECT 1"),
    /R106_SQL_BLOCKED/
  );

  await assert.rejects(
    () => client.query("COMMIT"),
    /R106_COMMIT_FORBIDDEN/
  );

  await client.query("ROLLBACK");
  client.release();
  await pool.end();

  assert.equal(state.connectCalled, 1);
  assert.equal(state.begin, 1);
  assert.equal(state.rollback, 1);
  assert.equal(state.commitBlocked, 1);
  assert.equal(state.released, 1);
  assert.equal(state.closed, 1);

  console.log("PASS: MOCK_CLIENT_BEGIN");
  console.log("PASS: MOCK_SQL_FAILURE");
  console.log("PASS: COMMIT_NOT_FORWARDED");
  console.log("PASS: ROLLBACK_EXECUTED");
  console.log("PASS: CLIENT_RELEASED");
  console.log("PASS: MOCK_POOL_CLOSED");
});