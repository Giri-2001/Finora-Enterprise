"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createUsernameNoncePgRepository
} = require("./registrationUsernameNoncePgRepository");

const KEY_A = "a".repeat(64);
const KEY_B = "b".repeat(64);

function repository(query) {
  return createUsernameNoncePgRepository({
    pool: { query }
  });
}

function accepted() {
  return {
    rowCount: 1,
    rows: [{ consumed: 1 }]
  };
}

function rejected() {
  return {
    rowCount: 0,
    rows: []
  };
}

test("01 PostgreSQL pool required", () => {
  assert.throws(
    () => createUsernameNoncePgRepository(),
    /PG_POOL_REQUIRED/
  );

  assert.throws(
    () => createUsernameNoncePgRepository({
      pool: {}
    }),
    /PG_POOL_REQUIRED/
  );
});

test("02 first nonce consumption accepted", async () => {
  const repo = repository(async () => accepted());

  assert.equal(
    await repo.consumeOnce(KEY_A, 90),
    true
  );
});

test("03 duplicate nonce consumption rejected", async () => {
  const keys = new Set();

  const repo = repository(async (_, params) => {
    if (keys.has(params[0])) return rejected();
    keys.add(params[0]);
    return accepted();
  });

  assert.equal(await repo.consumeOnce(KEY_A, 90), true);
  assert.equal(await repo.consumeOnce(KEY_A, 90), false);
});

test("04 separate nonce keys independently accepted", async () => {
  const keys = new Set();

  const repo = repository(async (_, params) => {
    if (keys.has(params[0])) return rejected();
    keys.add(params[0]);
    return accepted();
  });

  assert.equal(await repo.consumeOnce(KEY_A, 90), true);
  assert.equal(await repo.consumeOnce(KEY_B, 90), true);
});

test("05 invalid key rejected without query", async () => {
  let calls = 0;

  const repo = repository(async () => {
    calls++;
    return accepted();
  });

  for (const key of [
    null,
    undefined,
    "",
    "a".repeat(63),
    "z".repeat(64),
    "A".repeat(64),
    Buffer.alloc(32)
  ]) {
    assert.equal(await repo.consumeOnce(key, 90), false);
  }

  assert.equal(calls, 0);
});

test("06 short or invalid TTL rejected", async () => {
  let calls = 0;

  const repo = repository(async () => {
    calls++;
    return accepted();
  });

  for (const ttl of [
    undefined,
    null,
    0,
    30,
    89,
    90.5,
    301,
    "90"
  ]) {
    assert.equal(await repo.consumeOnce(KEY_A, ttl), false);
  }

  assert.equal(calls, 0);
});

test("07 TTL 90 and 300 allowed", async () => {
  const ttls = [];

  const repo = repository(async (_, params) => {
    ttls.push(params[1]);
    return accepted();
  });

  assert.equal(await repo.consumeOnce(KEY_A, 90), true);
  assert.equal(await repo.consumeOnce(KEY_B, 300), true);
  assert.deepEqual(ttls, [90, 300]);
});

test("08 SQL uses parameters and conflict guard", async () => {
  let observed;

  const repo = repository(async (sql, params) => {
    observed = { sql, params };
    return accepted();
  });

  assert.equal(await repo.consumeOnce(KEY_A, 90), true);

  assert.match(observed.sql, /ON CONFLICT/);
  assert.match(observed.sql, /DO NOTHING/);
  assert.match(observed.sql, /RETURNING 1 AS consumed/);
  assert.match(observed.sql, /clock_timestamp\(\)/);
  assert.match(observed.sql, /decode\(\$1::text/);
  assert.match(observed.sql, /\$2::integer/);

  assert.deepEqual(observed.params, [KEY_A, 90]);
  assert.equal(observed.sql.includes(KEY_A), false);
});

test("09 database exception fails closed", async () => {
  const repo = repository(async () => {
    throw new Error("DATABASE_UNAVAILABLE");
  });

  assert.equal(await repo.consumeOnce(KEY_A, 90), false);
});

test("10 malformed DB result fails closed", async () => {
  const results = [
    null,
    undefined,
    {},
    { rowCount: 1 },
    { rows: [], rowCount: 1 },
    { rows: [{ consumed: 0 }], rowCount: 1 },
    { rows: [{ consumed: "1" }], rowCount: 1 },
    { rows: [{ consumed: 1 }], rowCount: 2 }
  ];

  for (const result of results) {
    const repo = repository(async () => result);
    assert.equal(await repo.consumeOnce(KEY_A, 90), false);
  }
});

test("11 two repository objects share mock authority", async () => {
  const keys = new Set();

  const pool = {
    async query(_, params) {
      if (keys.has(params[0])) return rejected();
      keys.add(params[0]);
      return accepted();
    }
  };

  const a = createUsernameNoncePgRepository({ pool });
  const b = createUsernameNoncePgRepository({ pool });

  assert.equal(await a.consumeOnce(KEY_A, 90), true);
  assert.equal(await b.consumeOnce(KEY_A, 90), false);
});

test("12 repository public interface immutable", () => {
  const repo = repository(async () => accepted());

  assert.equal(Object.isFrozen(repo), true);
  assert.equal(typeof repo.consumeOnce, "function");
});

test("13 stale existing nonce is not overwritten", async () => {
  let calls = 0;

  const repo = repository(async () => {
    calls++;
    return calls === 1 ? accepted() : rejected();
  });

  assert.equal(await repo.consumeOnce(KEY_A, 90), true);
  assert.equal(await repo.consumeOnce(KEY_A, 300), false);
});

test("14 unexpected query result rejected", async () => {
  const repo = repository(async () => ({
    rowCount: 1,
    rows: [{ consumed: true }]
  }));

  assert.equal(await repo.consumeOnce(KEY_A, 90), false);
});