"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationIntentAtomic: create
} = require("./registrationIntentCreationAtomic");

const SECRET = "I".repeat(40);

function setup(options = {}) {
  const state = {
    events: [],
    parameters: null,
    sql: null
  };

  const client = {
    async query(sql, params) {
      if (sql === "BEGIN" ||
          sql === "COMMIT" ||
          sql === "ROLLBACK") {
        state.events.push(sql);
        return { rowCount: 0, rows: [] };
      }

      state.events.push("INSERT");
      state.sql = sql;
      state.parameters = params;

      if (options.error) {
        throw options.error;
      }

      if (options.invalidResult) {
        return { rowCount: 0, rows: [] };
      }

      return {
        rowCount: 1,
        rows: [{
          registration_intent_id: params[0],
          email: params[1]
        }]
      };
    }
  };

  return { client, state };
}

test("01 valid Gmail creates intent", async () => {
  const { client } = setup();

  const result = await create({
    client,
    email: "owner@gmail.com",
    tokenSecret: SECRET
  });

  assert.equal(result.status, "CREATED");
  assert.match(
    result.registrationIntentId,
    /^[0-9a-f-]{36}$/
  );
  assert.match(result.bearerToken, /^[a-f0-9]{64}$/);
  assert.equal(result.expiresInSeconds, 900);
});

test("02 Gmail is normalized", async () => {
  const { client, state } = setup();

  const result = await create({
    client,
    email: "  OWNER@GMAIL.COM  ",
    tokenSecret: SECRET
  });

  assert.equal(result.email, "owner@gmail.com");
  assert.equal(state.parameters[1], "owner@gmail.com");
});

test("03 only digest enters SQL parameters", async () => {
  const { client, state } = setup();

  const result = await create({
    client,
    email: "owner@gmail.com",
    tokenSecret: SECRET
  });

  assert.equal(state.parameters.length, 3);
  assert.match(state.parameters[2], /^[a-f0-9]{64}$/);

  assert.notEqual(
    state.parameters[2],
    result.bearerToken
  );

  assert.equal(
    JSON.stringify(state.parameters).includes(
      result.bearerToken
    ),
    false
  );
});

test("04 exactly one transaction commits", async () => {
  const { client, state } = setup();

  await create({
    client,
    email: "owner@gmail.com",
    tokenSecret: SECRET
  });

  assert.deepEqual(
    state.events,
    ["BEGIN", "INSERT", "COMMIT"]
  );
});

test("05 invalid Gmail avoids database", async () => {
  const { client, state } = setup();

  const result = await create({
    client,
    email: "owner@example.com",
    tokenSecret: SECRET
  });

  assert.equal(result.status, "INVALID_GMAIL");
  assert.equal(state.events.length, 0);
});

test("06 weak secret avoids database", async () => {
  const { client, state } = setup();

  await assert.rejects(
    create({
      client,
      email: "owner@gmail.com",
      tokenSecret: "weak"
    }),
    /INTENT_AUTH_SECRET_NOT_CONFIGURED/
  );

  assert.equal(state.events.length, 0);
});

test("07 database INSERT error rolls back", async () => {
  const error = Object.assign(
    new Error("database conflict"),
    { code: "23505" }
  );

  const { client, state } = setup({ error });

  await assert.rejects(
    create({
      client,
      email: "owner@gmail.com",
      tokenSecret: SECRET
    }),
    e => e.code === "23505"
  );

  assert.deepEqual(
    state.events,
    ["BEGIN", "INSERT", "ROLLBACK"]
  );
});

test("08 invalid INSERT result rolls back", async () => {
  const { client, state } = setup({
    invalidResult: true
  });

  await assert.rejects(
    create({
      client,
      email: "owner@gmail.com",
      tokenSecret: SECRET
    }),
    /INTENT_INSERT_CONFLICT/
  );

  assert.deepEqual(
    state.events,
    ["BEGIN", "INSERT", "ROLLBACK"]
  );
});

test("09 SQL is parameterized", async () => {
  const { client, state } = setup();

  await create({
    client,
    email: "owner@gmail.com",
    tokenSecret: SECRET
  });

  assert.ok(state.sql.includes("$1"));
  assert.ok(state.sql.includes("$2"));
  assert.ok(state.sql.includes("$3"));
  assert.ok(state.sql.includes("15 minutes"));
  assert.equal(
    state.sql.includes("owner@gmail.com"),
    false
  );
});

test("10 missing client rejected", async () => {
  await assert.rejects(
    create({
      client: null,
      email: "owner@gmail.com",
      tokenSecret: SECRET
    }),
    /INVALID_DB_CLIENT/
  );
});

test("11 distinct calls create distinct credentials", async () => {
  const { client } = setup();

  const first = await create({
    client,
    email: "owner@gmail.com",
    tokenSecret: SECRET
  });

  const second = await create({
    client,
    email: "owner@gmail.com",
    tokenSecret: SECRET
  });

  assert.notEqual(
    first.registrationIntentId,
    second.registrationIntentId
  );

  assert.notEqual(
    first.bearerToken,
    second.bearerToken
  );
});

test("12 result never returns token digest", async () => {
  const { client } = setup();

  const result = await create({
    client,
    email: "owner@gmail.com",
    tokenSecret: SECRET
  });

  assert.equal(
    Object.hasOwn(result, "tokenDigest"),
    false
  );

  assert.equal(Object.isFrozen(result), true);
});