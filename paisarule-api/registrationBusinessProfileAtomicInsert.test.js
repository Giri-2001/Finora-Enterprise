"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  insertRegistrationBusinessProfile: insert
} = require("./registrationBusinessProfileAtomicInsert");

const ID =
  "123e4567-e89b-42d3-a456-426614174000";

function profile(overrides = {}) {
  return {
    businessName: "Sri Lakshmi Finance",
    branchArea: "Piler Branch",
    ownerName: "Test Owner",
    whatsapp: "9876543210",
    username: "testbranch1",
    ...overrides
  };
}

function setup(options = {}) {
  const state = {
    calls: 0,
    sql: "",
    params: null
  };

  const client = {
    async query(sql, params) {
      state.calls++;
      state.sql = sql;
      state.params = params;

      if (options.failure) {
        throw options.failure;
      }

      if (options.result) {
        return options.result;
      }

      return {
        rowCount: 1,
        rows: [{
          registration_intent_id: params[0],
          username: params[5]
        }]
      };
    }
  };

  return { client, state };
}

test("01 valid profile inserted", async () => {
  const { client } = setup();

  const result = await insert({
    client,
    registrationIntentId: ID,
    profile: profile()
  });

  assert.equal(result.status, "INSERTED");
  assert.equal(result.registrationIntentId, ID);
});

test("02 exact six SQL parameters", async () => {
  const { client, state } = setup();

  await insert({
    client,
    registrationIntentId: ID,
    profile: profile()
  });

  assert.deepEqual(state.params, [
    ID,
    "Sri Lakshmi Finance",
    "Piler Branch",
    "Test Owner",
    "9876543210",
    "testbranch1"
  ]);
});

test("03 SQL uses parameter placeholders", async () => {
  const { client, state } = setup();

  await insert({
    client,
    registrationIntentId: ID,
    profile: profile()
  });

  for (let i = 1; i <= 6; i++) {
    assert.ok(state.sql.includes("$" + i));
  }

  assert.ok(
    state.sql.includes(
      "paisarule_registration_application_profiles"
    )
  );

  assert.equal(
    state.sql.includes("Sri Lakshmi Finance"),
    false
  );
});

test("04 invalid profile causes no DB query", async () => {
  const { client, state } = setup();

  const result = await insert({
    client,
    registrationIntentId: ID,
    profile: profile({ whatsapp: "1234567890" })
  });

  assert.equal(result.status, "INVALID_BUSINESS_PROFILE");
  assert.equal(state.calls, 0);
});

test("05 invalid intent causes no DB query", async () => {
  const { client, state } = setup();

  const result = await insert({
    client,
    registrationIntentId: "invalid",
    profile: profile()
  });

  assert.equal(
    result.status,
    "INVALID_REGISTRATION_REFERENCE"
  );

  assert.equal(state.calls, 0);
});

test("06 absent client rejected", async () => {
  await assert.rejects(
    insert({
      client: null,
      registrationIntentId: ID,
      profile: profile()
    }),
    /INVALID_DB_CLIENT/
  );
});

test("07 duplicate username SQL error propagates", async () => {
  const failure = Object.assign(
    new Error("duplicate username"),
    { code: "23505" }
  );

  const { client } = setup({ failure });

  await assert.rejects(
    insert({
      client,
      registrationIntentId: ID,
      profile: profile()
    }),
    error => error.code === "23505"
  );
});

test("08 foreign key SQL error propagates", async () => {
  const failure = Object.assign(
    new Error("missing parent"),
    { code: "23503" }
  );

  const { client } = setup({ failure });

  await assert.rejects(
    insert({
      client,
      registrationIntentId: ID,
      profile: profile()
    }),
    error => error.code === "23503"
  );
});

test("09 zero inserted rows rejected", async () => {
  const { client } = setup({
    result: { rowCount: 0, rows: [] }
  });

  await assert.rejects(
    insert({
      client,
      registrationIntentId: ID,
      profile: profile()
    }),
    /PROFILE_INSERT_CONFLICT/
  );
});

test("10 mismatched returned intent rejected", async () => {
  const { client } = setup({
    result: {
      rowCount: 1,
      rows: [{
        registration_intent_id:
          "123e4567-e89b-42d3-a456-426614174099",
        username: "testbranch1"
      }]
    }
  });

  await assert.rejects(
    insert({
      client,
      registrationIntentId: ID,
      profile: profile()
    }),
    /PROFILE_INSERT_CONFLICT/
  );
});

test("11 normalized names passed to SQL", async () => {
  const { client, state } = setup();

  await insert({
    client,
    registrationIntentId: ID,
    profile: profile({
      businessName: "  Sri   Lakshmi Finance  "
    })
  });

  assert.equal(
    state.params[1],
    "Sri Lakshmi Finance"
  );
});

test("12 no transaction ownership in helper", async () => {
  const { client, state } = setup();

  await insert({
    client,
    registrationIntentId: ID,
    profile: profile()
  });

  assert.equal(state.calls, 1);
  assert.equal(
    /^\s*INSERT INTO/i.test(state.sql),
    true
  );
});