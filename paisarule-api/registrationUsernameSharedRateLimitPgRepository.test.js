"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createSharedUsernamePgLimiter
} = require("./registrationUsernameSharedRateLimitPgRepository");

const DIGEST = Buffer.alloc(32, 7);

function fakePool(options = {}) {
  const calls = [];
  const client = {
    release(error) {
      calls.push({
        type: "RELEASE",
        broken: Boolean(error)
      });
    },
    async query(query) {
      const text = typeof query === "string"
        ? query
        : query.text;

      calls.push({
        type: "QUERY",
        text,
        values: typeof query === "string"
          ? null
          : query.values
      });

      if (
        options.failOn &&
        text.includes(options.failOn)
      ) {
        throw new Error("SIMULATED_DATABASE_ERROR");
      }

      if (text.includes("date_trunc")) {
        return {
          rows: [{
            window_start: new Date("2026-11-18T12:00:00Z")
          }]
        };
      }

      if (text.includes("INSERT INTO")) {
        const scope = query.values[0];

        if (
          scope === "GLOBAL" &&
          options.blockGlobal
        ) {
          return { rows: [] };
        }

        if (
          scope === "PEER" &&
          options.blockPeer
        ) {
          return { rows: [] };
        }

        if (
          options.malformed &&
          scope === options.malformed
        ) {
          return { rows: [{ hit_count: "invalid" }] };
        }

        return { rows: [{ hit_count: 1 }] };
      }

      return { rows: [] };
    }
  };

  return {
    calls,
    pool: {
      async connect() {
        if (options.connectFails) {
          throw new Error("CONNECTION_FAILED");
        }
        return client;
      }
    }
  };
}

function statements(calls) {
  return calls
    .filter(call => call.type === "QUERY")
    .map(call => call.text);
}

test("01 trusted PostgreSQL pool required", () => {
  assert.throws(
    () => createSharedUsernamePgLimiter({}),
    /TRUSTED_PG_POOL_REQUIRED/
  );
});

test("02 invalid digest fails closed", async () => {
  const fake = fakePool();
  const limiter = createSharedUsernamePgLimiter({
    pool: fake.pool
  });

  const result = await limiter.checkAndConsume("127.0.0.1");

  assert.equal(result.allowed, false);
  assert.equal(result.reason, "SHARED_LIMIT_UNAVAILABLE");
  assert.equal(fake.calls.length, 0);
});

test("03 valid request commits both counters", async () => {
  const fake = fakePool();
  const limiter = createSharedUsernamePgLimiter({
    pool: fake.pool
  });

  const result = await limiter.checkAndConsume(DIGEST);

  assert.equal(result.allowed, true);

  const sql = statements(fake.calls);

  assert.equal(sql[0], "BEGIN");
  assert.match(sql[1], /pg_advisory_xact_lock/);
  assert.match(sql[2], /clock_timestamp/);
  assert.match(sql[3], /INSERT INTO/);
  assert.match(sql[4], /INSERT INTO/);
  assert.equal(sql[5], "COMMIT");

  const increments = fake.calls.filter(
    call => call.type === "QUERY" && Array.isArray(call.values) &&
      call.type === "QUERY"
  );

  assert.equal(increments[0].values[0], "GLOBAL");
  assert.equal(increments[0].values[3], 300);
  assert.equal(increments[1].values[0], "PEER");
  assert.equal(increments[1].values[3], 20);

  assert.equal(
    fake.calls.filter(c => c.type === "RELEASE").length,
    1
  );
});

test("04 global limit rejects and rolls back", async () => {
  const fake = fakePool({ blockGlobal: true });
  const limiter = createSharedUsernamePgLimiter({
    pool: fake.pool
  });

  const result = await limiter.checkAndConsume(DIGEST);

  assert.equal(result.allowed, false);
  assert.equal(result.reason, "RATE_LIMITED");
  assert.equal(result.retryAfterSeconds, 60);

  const sql = statements(fake.calls);
  assert.ok(sql.includes("ROLLBACK"));
  assert.ok(!sql.includes("COMMIT"));

  assert.equal(
    fake.calls.filter(c => c.type === "QUERY" && Array.isArray(c.values)).length,
    1
  );
});

test("05 peer rejection rolls back global increment", async () => {
  const fake = fakePool({ blockPeer: true });
  const limiter = createSharedUsernamePgLimiter({
    pool: fake.pool
  });

  const result = await limiter.checkAndConsume(DIGEST);

  assert.equal(result.reason, "RATE_LIMITED");

  const sql = statements(fake.calls);
  assert.ok(sql.includes("ROLLBACK"));
  assert.ok(!sql.includes("COMMIT"));

  assert.equal(
    fake.calls.filter(c => c.type === "QUERY" && Array.isArray(c.values)).length,
    2
  );
});

test("06 database connection failure fails closed", async () => {
  const fake = fakePool({ connectFails: true });
  const limiter = createSharedUsernamePgLimiter({
    pool: fake.pool
  });

  const result = await limiter.checkAndConsume(DIGEST);

  assert.equal(result.allowed, false);
  assert.equal(result.reason, "SHARED_LIMIT_UNAVAILABLE");
});

test("07 SQL failure triggers rollback", async () => {
  const fake = fakePool({ failOn: "INSERT INTO" });
  const limiter = createSharedUsernamePgLimiter({
    pool: fake.pool
  });

  const result = await limiter.checkAndConsume(DIGEST);

  assert.equal(result.reason, "SHARED_LIMIT_UNAVAILABLE");
  assert.ok(statements(fake.calls).includes("ROLLBACK"));
});

test("08 malformed global result fails closed", async () => {
  const fake = fakePool({ malformed: "GLOBAL" });
  const limiter = createSharedUsernamePgLimiter({
    pool: fake.pool
  });

  const result = await limiter.checkAndConsume(DIGEST);

  assert.equal(result.allowed, false);
  assert.equal(result.reason, "SHARED_LIMIT_UNAVAILABLE");
  assert.ok(statements(fake.calls).includes("ROLLBACK"));
});

test("09 malformed peer result fails closed", async () => {
  const fake = fakePool({ malformed: "PEER" });
  const limiter = createSharedUsernamePgLimiter({
    pool: fake.pool
  });

  const result = await limiter.checkAndConsume(DIGEST);

  assert.equal(result.allowed, false);
  assert.ok(statements(fake.calls).includes("ROLLBACK"));
});

test("10 SQL is parameterized", async () => {
  const fake = fakePool();
  const limiter = createSharedUsernamePgLimiter({
    pool: fake.pool
  });

  await limiter.checkAndConsume(DIGEST);

  const increments = fake.calls.filter(
    call => call.type === "QUERY" && Array.isArray(call.values)
  );

  assert.equal(increments.length, 2);

  for (const increment of increments) {
    assert.match(increment.text, /\$1/);
    assert.match(increment.text, /\$2/);
    assert.match(increment.text, /\$3/);
    assert.match(increment.text, /\$4/);

    assert.equal(
      increment.values[1].length,
      32
    );
  }
});

test("11 PostgreSQL clock defines window", async () => {
  const fake = fakePool();
  const limiter = createSharedUsernamePgLimiter({
    pool: fake.pool
  });

  await limiter.checkAndConsume(DIGEST);

  const increments = fake.calls.filter(
    call => call.type === "QUERY" && Array.isArray(call.values)
  );

  assert.equal(
    increments[0].values[2].toISOString(),
    "2026-11-18T12:00:00.000Z"
  );

  assert.equal(
    increments[1].values[2].toISOString(),
    "2026-11-18T12:00:00.000Z"
  );
});

test("12 no local-counter fallback", async () => {
  const fake = fakePool({ connectFails: true });
  const limiter = createSharedUsernamePgLimiter({
    pool: fake.pool
  });

  for (let i = 0; i < 3; i++) {
    const result = await limiter.checkAndConsume(DIGEST);
    assert.equal(result.allowed, false);
  }
});

test("13 global digest and peer digest differ", async () => {
  const fake = fakePool();
  const limiter = createSharedUsernamePgLimiter({
    pool: fake.pool
  });

  await limiter.checkAndConsume(DIGEST);

  const increments = fake.calls.filter(
    call => call.type === "QUERY" && Array.isArray(call.values)
  );

  assert.equal(
    increments[0].values[1].equals(DIGEST),
    false
  );
  assert.equal(
    increments[1].values[1].equals(DIGEST),
    true
  );
});

test("14 advisory lock precedes increments", async () => {
  const fake = fakePool();
  const limiter = createSharedUsernamePgLimiter({
    pool: fake.pool
  });

  await limiter.checkAndConsume(DIGEST);

  const sql = statements(fake.calls);
  const lockIndex = sql.findIndex(
    value => value.includes("pg_advisory_xact_lock")
  );
  const insertIndex = sql.findIndex(
    value => value.includes("INSERT INTO")
  );

  assert.ok(lockIndex >= 0);
  assert.ok(insertIndex > lockIndex);
});