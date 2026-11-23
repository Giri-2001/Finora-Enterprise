"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createUsernamePgRepository
} = require("./registrationUsernamePgRepository");

const {
  USERNAME_LOOKUP_SQL,
  createUsernameAvailabilityService
} = require("./registrationUsernameAvailability");

const {
  createUsernameHttpHandler,
  ROUTE
} = require("./registrationUsernameHttpHandler");

function makeRepository(result, capture) {
  const pool = {
    async query(query) {
      if (capture) capture(query);
      return result;
    }
  };

  return createUsernamePgRepository({ pool });
}

test("01 trusted PG pool required", () => {
  assert.throws(
    () => createUsernamePgRepository({}),
    { message: "TRUSTED_PG_POOL_REQUIRED" }
  );
});

test("02 unavailable username returns false", async () => {
  const repo = makeRepository({
    rows: [[false]]
  });

  assert.equal(
    await repo.existsByUsername("owner_01"),
    false
  );
});

test("03 taken username returns true", async () => {
  const repo = makeRepository({
    rows: [[true]]
  });

  assert.equal(
    await repo.existsByUsername("owner_01"),
    true
  );
});

test("04 SQL query is parameterized", async () => {
  let captured = null;

  const repo = makeRepository(
    { rows: [[false]] },
    query => { captured = query; }
  );

  await repo.existsByUsername("owner_01");

  assert.equal(captured.text, USERNAME_LOOKUP_SQL);
  assert.deepEqual(captured.values, ["owner_01"]);
  assert.equal(captured.rowMode, "array");
  assert.match(captured.text, /\$1/);
  assert.equal(
    captured.text.includes("owner_01"),
    false
  );
});

test("05 invalid username fails before DB", async () => {
  let calls = 0;

  const repo = createUsernamePgRepository({
    pool: {
      async query() {
        calls++;
        return { rows: [[false]] };
      }
    }
  });

  await assert.rejects(
    repo.existsByUsername("bad username"),
    { message: "INVALID_REPOSITORY_USERNAME" }
  );

  assert.equal(calls, 0);
});

test("06 uppercase direct query rejected", async () => {
  const repo = makeRepository({
    rows: [[false]]
  });

  await assert.rejects(
    repo.existsByUsername("OWNER_01"),
    { message: "INVALID_REPOSITORY_USERNAME" }
  );
});

test("07 malformed PG response denied", async () => {
  const repo = makeRepository({
    rows: [{ username_exists: false }]
  });

  await assert.rejects(
    repo.existsByUsername("owner_01"),
    { message: "INVALID_PG_USERNAME_RESULT" }
  );
});

test("08 empty PG response denied", async () => {
  const repo = makeRepository({
    rows: []
  });

  await assert.rejects(
    repo.existsByUsername("owner_01"),
    { message: "INVALID_PG_USERNAME_RESULT" }
  );
});

test("09 null PG response denied", async () => {
  const repo = makeRepository(null);

  await assert.rejects(
    repo.existsByUsername("owner_01"),
    { message: "INVALID_PG_USERNAME_RESULT" }
  );
});

test("10 PG query error propagates to service", async () => {
  const repo = createUsernamePgRepository({
    pool: {
      async query() {
        throw new Error("PRIVATE_PG_ERROR");
      }
    }
  });

  const service = createUsernameAvailabilityService({
    existsByUsername: repo.existsByUsername
  });

  const result = await service.checkAvailability(
    "owner_01"
  );

  assert.equal(result.available, false);
  assert.equal(
    result.reason,
    "AVAILABILITY_CHECK_UNAVAILABLE"
  );
});

test("11 PG error is sanitized by HTTP", async () => {
  const repo = createUsernamePgRepository({
    pool: {
      async query() {
        throw new Error("PRIVATE_DATABASE_DETAILS");
      }
    }
  });

  const handler = createUsernameHttpHandler({
    existsByUsername: repo.existsByUsername
  });

  let status = null;
  let body = null;

  await handler(
    {
      method: "GET",
      url: ROUTE + "?username=owner_01"
    },
    {
      writeHead(code) {
        status = code;
      },
      end(data) {
        body = JSON.parse(data);
      }
    }
  );

  assert.equal(status, 503);
  assert.equal(body.available, false);
  assert.equal(body.verified, false);
  assert.equal(
    JSON.stringify(body).includes("PRIVATE_DATABASE"),
    false
  );
});

test("12 repository performs SELECT only", async () => {
  let captured = null;

  const repo = makeRepository(
    { rows: [[false]] },
    query => { captured = query; }
  );

  await repo.existsByUsername("owner_01");

  assert.match(
    captured.text.trim(),
    /^SELECT EXISTS\s*\(/i
  );

  assert.doesNotMatch(
    captured.text,
    /\b(INSERT|UPDATE|DELETE|DROP|ALTER)\b/i
  );
});

test("13 missing table must not mean available", async () => {
  const repo = createUsernamePgRepository({
    pool: {
      async query() {
        const err = new Error("relation does not exist");
        err.code = "42P01";
        throw err;
      }
    }
  });

  const service = createUsernameAvailabilityService({
    existsByUsername: repo.existsByUsername
  });

  const result = await service.checkAvailability(
    "owner_01"
  );

  assert.equal(result.available, false);
  assert.equal(
    result.reason,
    "AVAILABILITY_CHECK_UNAVAILABLE"
  );
});

test("14 valid PG result reaches HTTP", async () => {
  const repo = makeRepository({
    rows: [[true]]
  });

  const handler = createUsernameHttpHandler({
    existsByUsername: repo.existsByUsername
  });

  let status = null;
  let body = null;

  await handler(
    {
      method: "GET",
      url: ROUTE + "?username=owner_01"
    },
    {
      writeHead(code) {
        status = code;
      },
      end(data) {
        body = JSON.parse(data);
      }
    }
  );

  assert.equal(status, 200);
  assert.equal(body.verified, true);
  assert.equal(body.available, false);
});