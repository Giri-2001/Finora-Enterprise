"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationSubmitAdapter
} = require("./registrationSubmitAdapter");

const ROUTE = "/registration/applications/submit";
const ID1 = "123e4567-e89b-42d3-a456-426614174000";
const ID2 = "123e4567-e89b-42d3-a456-426614174001";
const ID3 = "123e4567-e89b-42d3-a456-426614174002";
const ID4 = "123e4567-e89b-42d3-a456-426614174003";

function request(overrides = {}) {
  return {
    method: "POST",
    requestTarget: ROUTE,
    contentType: "application/json",
    bodyBytes: 300,
    body: {
      registrationIntentId: ID1,
      email: "owner@gmail.com",
      challengeId: ID2,
      profile: {
        businessName: "Sri Lakshmi Finance",
        branchArea: "Piler Branch",
        ownerName: "Test Owner",
        whatsapp: "9876543210",
        username: "testbranch1"
      },
      bearerToken: "a".repeat(64)
    },
    ...overrides
  };
}

function pending() {
  return {
    status: "PENDING",
    registrationIntentId: ID1,
    businessId: ID3,
    branchId: ID4
  };
}

function setup(options = {}) {
  const state = {
    connections: 0,
    releases: 0,
    calls: 0,
    arguments: null
  };

  const client = {
    async query() {},
    release() {
      state.releases++;
    }
  };

  const pool = options.pool || {
    async connect() {
      state.connections++;
      return client;
    }
  };

  const submitAtomic = options.submitAtomic || (
    async args => {
      state.calls++;
      state.arguments = args;
      return pending();
    }
  );

  const adapter = createRegistrationSubmitAdapter({
    pool,
    tokenSecret: "t".repeat(48),
    rateSecret: "r".repeat(48),
    submitAtomic
  });

  return { adapter, state };
}

test("01 successful PENDING result", async () => {
  const { adapter } = setup();
  const result = await adapter.submit(request());

  assert.equal(result.statusCode, 201);
  assert.equal(result.body.status, "PENDING");
  assert.equal(result.body.businessId, ID3);
  assert.equal(result.body.branchId, ID4);
});

test("02 atomic service receives exact references", async () => {
  const { adapter, state } = setup();

  await adapter.submit(request());

  assert.equal(state.calls, 1);
  assert.equal(state.arguments.registrationIntentId, ID1);
  assert.equal(state.arguments.challengeId, ID2);
  assert.equal(state.arguments.email, "owner@gmail.com");
  assert.equal(
    state.arguments.bearerToken,
    "a".repeat(64)
  );
  assert.ok(state.arguments.client);
});

test("03 checked-out client always released", async () => {
  const { adapter, state } = setup();

  await adapter.submit(request());

  assert.equal(state.connections, 1);
  assert.equal(state.releases, 1);
});

test("04 wrong HTTP method rejected before DB", async () => {
  const { adapter, state } = setup();

  const result = await adapter.submit(
    request({ method: "GET" })
  );

  assert.equal(result.statusCode, 400);
  assert.equal(state.connections, 0);
});

test("05 wrong route rejected before DB", async () => {
  const { adapter, state } = setup();

  const result = await adapter.submit(
    request({ requestTarget: ROUTE + "?force=true" })
  );

  assert.equal(result.statusCode, 400);
  assert.equal(state.connections, 0);
});

test("06 malformed body rejected before DB", async () => {
  const { adapter, state } = setup();

  const result = await adapter.submit(
    request({ body: { invalid: true } })
  );

  assert.equal(result.statusCode, 400);
  assert.equal(state.connections, 0);
});

test("07 oversized body rejected", async () => {
  const { adapter, state } = setup();

  const result = await adapter.submit(
    request({ bodyBytes: 9000 })
  );

  assert.equal(result.statusCode, 400);
  assert.equal(state.connections, 0);
});

test("08 unauthorized result sanitized", async () => {
  const { adapter } = setup({
    submitAtomic: async () => ({
      status: "UNAUTHORIZED"
    })
  });

  const result = await adapter.submit(request());

  assert.equal(result.statusCode, 401);
  assert.equal(
    result.body.error,
    "REGISTRATION_UNAUTHORIZED"
  );
});

test("09 OTP not ready rejected", async () => {
  const { adapter } = setup({
    submitAtomic: async () => ({
      status: "OTP_NOT_VERIFIED"
    })
  });

  const result = await adapter.submit(request());

  assert.equal(result.statusCode, 409);
  assert.equal(
    result.body.error,
    "REGISTRATION_NOT_READY"
  );
});

test("10 database connection failure fails closed", async () => {
  const { adapter } = setup({
    pool: {
      async connect() {
        throw new Error("DATABASE_DOWN");
      }
    }
  });

  const result = await adapter.submit(request());

  assert.equal(result.statusCode, 503);
  assert.equal(result.body.success, false);
});

test("11 atomic save exception fails closed", async () => {
  const { adapter, state } = setup({
    submitAtomic: async () => {
      throw new Error("PRIVATE_DATABASE_ERROR");
    }
  });

  const result = await adapter.submit(request());

  assert.equal(result.statusCode, 503);
  assert.equal(state.releases, 1);
  assert.equal(
    JSON.stringify(result).includes("PRIVATE_DATABASE_ERROR"),
    false
  );
});

test("12 invalid PENDING identity rejected", async () => {
  const { adapter } = setup({
    submitAtomic: async () => ({
      ...pending(),
      branchId: ID3
    })
  });

  const result = await adapter.submit(request());

  assert.equal(result.statusCode, 409);
  assert.equal(result.body.success, false);
});

test("13 strong distinct secrets required", () => {
  assert.throws(
    () => createRegistrationSubmitAdapter({
      pool: { connect: async () => ({}) },
      tokenSecret: "short",
      rateSecret: "short"
    }),
    /DISTINCT_STRONG_SECRETS_REQUIRED/
  );
});

test("14 successful response excludes credentials", async () => {
  const { adapter } = setup();

  const result = await adapter.submit(request());
  const json = JSON.stringify(result.body);

  assert.equal(json.includes("bearerToken"), false);
  assert.equal(json.includes("tokenSecret"), false);
  assert.equal(json.includes("a".repeat(64)), false);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.body), true);
});

test("15 validated profile reaches atomic save", async () => {
  const { adapter, state } = setup();

  const result = await adapter.submit(request());

  assert.equal(result.statusCode, 201);
  assert.equal(state.calls, 1);
  assert.equal(
    state.arguments.profile.username,
    "testbranch1"
  );
  assert.equal(
    state.arguments.profile.businessName,
    "Sri Lakshmi Finance"
  );
});

test("16 missing profile prevents DB checkout", async () => {
  const { adapter, state } = setup();
  const body = { ...request().body };
  delete body.profile;

  const result = await adapter.submit(request({ body }));

  assert.equal(result.statusCode, 400);
  assert.equal(state.connections, 0);
  assert.equal(state.calls, 0);
});

test("17 invalid profile prevents DB checkout", async () => {
  const { adapter, state } = setup();

  const result = await adapter.submit(request({
    body: {
      ...request().body,
      profile: {
        ...request().body.profile,
        whatsapp: "1234567890"
      }
    }
  }));

  assert.equal(result.statusCode, 400);
  assert.equal(state.connections, 0);
  assert.equal(state.calls, 0);
});