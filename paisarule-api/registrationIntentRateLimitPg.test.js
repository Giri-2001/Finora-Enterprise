"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationIntentRateLimiter
} = require("./registrationIntentRateLimitPg");

const SECRET = "R".repeat(40);

function setup(options = {}) {
  const state = {
    events: [],
    queries: [],
    releases: 0
  };

  const client = {
    async query(sql, params) {
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) {
        state.events.push(sql);
        return { rowCount: 0, rows: [] };
      }

      state.events.push("UPSERT");
      state.queries.push({ sql, params });

      if (options.sqlFailure) {
        throw new Error("SQL_FAILURE");
      }

      if (options.denyScope === params[0]) {
        return { rowCount: 0, rows: [] };
      }

      if (options.badResult) {
        return { rowCount: 2, rows: [] };
      }

      return {
        rowCount: 1,
        rows: [{ hit_count: 1 }]
      };
    },
    release() {
      state.releases++;
    }
  };

  const pool = {
    async connect() {
      state.events.push("CONNECT");

      if (options.connectionFailure) {
        throw new Error("DB_OFFLINE");
      }

      return client;
    }
  };

  const limiter = createRegistrationIntentRateLimiter({
    pool,
    rateSecret: SECRET
  });

  return { limiter, state };
}

const scope = {
  email: "owner@gmail.com",
  trustedIp: "127.0.0.1"
};

test("01 valid scope allowed", async () => {
  const { limiter } = setup();
  const result = await limiter.reserveRateLimit(scope);
  assert.equal(result.status, "ALLOWED");
});

test("02 both counters share transaction", async () => {
  const { limiter, state } = setup();
  await limiter.reserveRateLimit(scope);

  assert.deepEqual(state.events, [
    "CONNECT", "BEGIN", "UPSERT",
    "UPSERT", "COMMIT"
  ]);
});

test("03 Gmail first with cap five", async () => {
  const { limiter, state } = setup();
  await limiter.reserveRateLimit(scope);

  assert.equal(state.queries[0].params[0], "GMAIL");
  assert.equal(state.queries[0].params[2], 5);
});

test("04 IP second with cap thirty", async () => {
  const { limiter, state } = setup();
  await limiter.reserveRateLimit(scope);

  assert.equal(state.queries[1].params[0], "IP");
  assert.equal(state.queries[1].params[2], 30);
});

test("05 Gmail denial rolls back", async () => {
  const { limiter, state } = setup({
    denyScope: "GMAIL"
  });

  const result = await limiter.reserveRateLimit(scope);

  assert.equal(result.status, "DENIED");
  assert.equal(state.queries.length, 1);
  assert.ok(state.events.includes("ROLLBACK"));
  assert.equal(state.events.includes("COMMIT"), false);
});

test("06 IP denial rolls back Gmail counter", async () => {
  const { limiter, state } = setup({
    denyScope: "IP"
  });

  const result = await limiter.reserveRateLimit(scope);

  assert.equal(result.status, "DENIED");
  assert.equal(state.queries.length, 2);
  assert.ok(state.events.includes("ROLLBACK"));
  assert.equal(state.events.includes("COMMIT"), false);
});

test("07 identifiers are hashed", async () => {
  const { limiter, state } = setup();
  await limiter.reserveRateLimit(scope);

  for (const item of state.queries) {
    assert.match(item.params[1], /^[a-f0-9]{64}$/);
    assert.equal(
      JSON.stringify(item.params).includes("owner@gmail.com"),
      false
    );
    assert.equal(
      JSON.stringify(item.params).includes("127.0.0.1"),
      false
    );
  }
});

test("08 SQL failure rolls back and releases", async () => {
  const { limiter, state } = setup({
    sqlFailure: true
  });

  await assert.rejects(
    limiter.reserveRateLimit(scope),
    /SQL_FAILURE/
  );

  assert.ok(state.events.includes("ROLLBACK"));
  assert.equal(state.releases, 1);
});

test("09 invalid scope avoids database", async () => {
  const { limiter, state } = setup();

  const result = await limiter.reserveRateLimit({
    email: "owner@example.com",
    trustedIp: "not-an-ip"
  });

  assert.equal(result.status, "INVALID_SCOPE");
  assert.equal(state.events.length, 0);
});

test("10 weak secret rejected", () => {
  assert.throws(
    () => createRegistrationIntentRateLimiter({
      pool: { connect: async () => ({}) },
      rateSecret: "weak"
    }),
    /STRONG_RATE_SECRET_REQUIRED/
  );
});

test("11 invalid result fails closed", async () => {
  const { limiter, state } = setup({
    badResult: true
  });

  await assert.rejects(
    limiter.reserveRateLimit(scope),
    /INVALID_RATE_LIMIT_RESULT/
  );

  assert.ok(state.events.includes("ROLLBACK"));
});

test("12 database connection failure propagates", async () => {
  const { limiter } = setup({
    connectionFailure: true
  });

  await assert.rejects(
    limiter.reserveRateLimit(scope),
    /DB_OFFLINE/
  );
});

test("13 SQL uses single atomic upsert", async () => {
  const { limiter, state } = setup();
  await limiter.reserveRateLimit(scope);

  const sql = state.queries[0].sql;

  assert.match(sql, /ON CONFLICT/);
  assert.match(sql, /DO UPDATE SET/);
  assert.match(sql, /hit_count < \$3/);
  assert.match(sql, /date_bin/);
});

test("14 PostgreSQL client always released", async () => {
  const { limiter, state } = setup();
  await limiter.reserveRateLimit(scope);

  assert.equal(state.releases, 1);
});