"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  assertTarget,
  createProtectedPool
} = require("./registrationRealHttpProtectedPoolR127");

const GOOD =
  "postgresql://paisarule_d515_test_runner:dummy@" +
  "127.0.0.1:55442/paisarule_d515_http_disposable";

function fakeDriver(state) {
  return class FakePool {
    constructor(config) {
      state.constructed++;
      assertTarget(config.connectionString);
      assert.equal(config.max, 1);
    }

    async connect() {
      state.connected++;

      return {
        async query(sql) {
          const cmd = sql.trim().toUpperCase();
          state.commands.push(cmd);

          if (cmd.startsWith("SELECT")) {
            return {
              rows: [{
                db: "paisarule_d515_http_disposable",
                host: "127.0.0.1",
                port: 55442,
                version: 180007,
                readonly: "on"
              }]
            };
          }

          if (
            state.failBegin &&
            cmd === "BEGIN READ WRITE"
          ) {
            throw new Error("SIMULATED_BEGIN_FAILURE");
          }

          if (
            state.failRollback &&
            cmd === "ROLLBACK"
          ) {
            throw new Error("SIMULATED_ROLLBACK_FAILURE");
          }

          return { rows: [], rowCount: 0 };
        },

        release(force) {
          state.released++;
          state.destroyed = force === true;
        }
      };
    }

    async end() {
      state.closed++;
    }
  };
}

function state() {
  return {
    constructed: 0,
    connected: 0,
    commands: [],
    released: 0,
    closed: 0,
    destroyed: false,
    failRollback: false, failBegin: false
  };
}

test("R127 allowlist blocks non-disposable destinations", () => {
  assert.equal(assertTarget(GOOD), true);

  const bad = [
    GOOD.replace(
      "paisarule_d515_http_disposable",
      "paisarule_pg18_registration_staging"
    ),
    GOOD.replace("127.0.0.1", "localhost"),
    GOOD.replace("55442", "5432"),
    GOOD.replace("paisarule_d515_test_runner:", "otheruser:"),
    GOOD + "?sslmode=require"
  ];

  for (const url of bad) {
    assert.throws(() => assertTarget(url));
  }

  const superuserUrl = GOOD.replace(
    "paisarule_d515_test_runner:",
    "postgres:"
  );

  assert.throws(() => assertTarget(superuserUrl));

  console.log("PASS: SUPERUSER_CONNECTION_BLOCKED");
  console.log("PASS: DISPOSABLE_ALLOWLIST");
});

test("R127 rejects destination before driver creation", () => {
  const s = state();

  assert.throws(() => createProtectedPool({
    connectionString: GOOD.replace("55442", "5432"),
    PoolClass: fakeDriver(s),
    fixture: async () => {}
  }));

  assert.equal(s.constructed, 0);
  console.log("PASS: INVALID_TARGET_DRIVER_NOT_CREATED");
});

test("R127 complete rollback with duplicate rollback", async () => {
  const s = state();
  let fixtures = 0;

  const pool = createProtectedPool({
    connectionString: GOOD,
    PoolClass: fakeDriver(s),
    fixture: async client => {
      fixtures++;
      await client.query("INSERT INTO public.paisarule_registration_intents (x) VALUES (1)");
    }
  });

  await assert.rejects(
    () => pool.query("SELECT 1"),
    /R127_DIRECT_POOL_QUERY_FORBIDDEN/
  );

  const client = await pool.connect();

  await client.query("BEGIN");
  await client.query("REGISTRATION_SQL");

  await assert.rejects(
    () => client.query("COMMIT"),
    /R127_COMMIT_FORCIBLY_BLOCKED/
  );

  await client.query("ROLLBACK");
  client.release();
  await pool.end();

  assert.equal(fixtures, 1);
  assert.equal(s.connected, 1);
  assert.equal(s.released, 1);
  assert.equal(s.destroyed, true);
  assert.equal(s.closed, 1);

  assert.equal(
    s.commands.filter(x => x === "ROLLBACK").length,
    1
  );

  assert.equal(s.commands.includes("COMMIT"), false);
  assert.equal(
    s.commands.includes("BEGIN READ WRITE"),
    true
  );
  assert.equal(
    s.commands.some(
      x => x.includes("DEFAULT_TRANSACTION_READ_ONLY = OFF")
    ),
    false
  );
  console.log("PASS: TRANSACTION_SCOPED_WRITE_MODE");
  console.log("PASS: COMMIT_BLOCKED_AND_ROLLED_BACK");
  console.log("PASS: DUPLICATE_ROLLBACK_SAFE");
  console.log("PASS: CLIENT_RELEASED");
});

test("R127 uncertain rollback destroys connection", async () => {
  const s = state();
  s.failRollback = true;

  const pool = createProtectedPool({
    connectionString: GOOD,
    PoolClass: fakeDriver(s),
    fixture: async () => {}
  });

  const client = await pool.connect();
  await client.query("BEGIN");

  await assert.rejects(
    () => client.query("COMMIT"),
    /R127_ROLLBACK_UNCONFIRMED/
  );

  client.release();
  await pool.end();

  assert.equal(s.destroyed, true);
  console.log("PASS: UNCERTAIN_CONNECTION_DESTROYED");
});

test("R127 alternate transaction control rejected", async () => {
  const s = state();

  const pool = createProtectedPool({
    connectionString: GOOD,
    PoolClass: fakeDriver(s),
    fixture: async () => {}
  });

  const client = await pool.connect();
  await client.query("BEGIN");

  for (const cmd of [
    "COMMIT;",
    "END;",
    "PREPARE TRANSACTION 'x'",
    "SAVEPOINT x"
  ]) {
    await assert.rejects(
      () => client.query(cmd),
      /R127_TRANSACTION_CONTROL_FORBIDDEN/
    );
  }

  await client.query("ROLLBACK");
  client.release();
  await pool.end();

  assert.equal(s.commands.includes("COMMIT;"), false);
  console.log("PASS: ALTERNATE_TRANSACTION_CONTROL_BLOCKED");
});
test("R128 BEGIN failure destroys connection", async () => {
  const s = state();
  s.failBegin = true;

  const pool = createProtectedPool({
    connectionString: GOOD,
    PoolClass: fakeDriver(s),
    fixture: async () => {}
  });

  const client = await pool.connect();

  await assert.rejects(
    () => client.query("BEGIN"),
    /SIMULATED_BEGIN_FAILURE/
  );

  await pool.end();

  assert.equal(s.released, 1);
  assert.equal(s.destroyed, true);
  assert.equal(s.closed, 1);

  console.log("PASS: BEGIN_FAILURE_CONNECTION_DESTROYED");
});
test("R130 fixture cannot bypass transaction protection", async () => {
  const s = state();

  const pool = createProtectedPool({
    connectionString: GOOD,
    PoolClass: fakeDriver(s),
    fixture: async client => {
      assert.equal(client.release, undefined);
      assert.equal(client.end, undefined);
      assert.equal(client.connect, undefined);

      for (const sql of [
        "COMMIT",
        "ROLLBACK",
        "SET default_transaction_read_only = off",
        "INSERT INTO public.paisarule_businesses VALUES (1)",
        "INSERT INTO public.paisarule_registration_intents VALUES (1); COMMIT"
      ]) {
        await assert.rejects(
          () => client.query(sql),
          /R130_FIXTURE_SQL_FORBIDDEN/
        );
      }

      await client.query(
        "INSERT INTO public.paisarule_registration_intents (x) VALUES (1)"
      );
    }
  });

  const client = await pool.connect();

  await client.query("BEGIN");

  await assert.rejects(
    () => client.query("COMMIT"),
    /R127_COMMIT_FORCIBLY_BLOCKED/
  );

  await client.query("ROLLBACK");
  client.release();
  await pool.end();

  assert.equal(s.commands.includes("COMMIT"), false);
  assert.equal(s.released, 1);
  assert.equal(s.destroyed, true);

  console.log("PASS: RAW_CLIENT_NOT_EXPOSED");
  console.log("PASS: FIXTURE_TRANSACTION_COMMANDS_BLOCKED");
  console.log("PASS: FIXTURE_TABLE_ALLOWLIST");
});

test("R130 forbidden fixture operation triggers rollback", async () => {
  const s = state();

  const pool = createProtectedPool({
    connectionString: GOOD,
    PoolClass: fakeDriver(s),
    fixture: async client => {
      await client.query("COMMIT");
    }
  });

  const client = await pool.connect();

  await assert.rejects(
    () => client.query("BEGIN"),
    /R130_FIXTURE_SQL_FORBIDDEN/
  );

  client.release();
  await pool.end();

  assert.equal(s.commands.includes("COMMIT"), false);
  assert.equal(
    s.commands.filter(x => x === "ROLLBACK").length,
    1
  );
  assert.equal(s.destroyed, true);

  console.log("PASS: FORBIDDEN_FIXTURE_FORCES_ROLLBACK");
});