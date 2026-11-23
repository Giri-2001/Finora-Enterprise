"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationIntentAdapter
} = require("./registrationIntentAdapter");

const ROUTE = "/registration/intents";
const ID = "123e4567-e89b-42d3-a456-426614174000";
const TOKEN = "a".repeat(64);
const SECRET = "T".repeat(40);

function request(overrides = {}) {
  return {
    method: "POST",
    requestTarget: ROUTE,
    contentType: "application/json",
    bodyBytes: 40,
    trustedIp: "127.0.0.1",
    body: { email: "owner@gmail.com" },
    ...overrides
  };
}

function setup(options = {}) {
  const state = {
    limits: 0,
    connections: 0,
    releases: 0,
    writes: 0,
    lastRateScope: null,
    lastAtomic: null
  };

  const pool = {
    async connect() {
      state.connections++;
      if (options.connectionFailure) {
        throw new Error("DB_OFFLINE");
      }

      return {
        async query() {},
        release() {
          state.releases++;
        }
      };
    }
  };

  const reserveRateLimit = async scope => {
    state.limits++;
    state.lastRateScope = scope;

    if (options.limiterFailure) {
      throw new Error("LIMITER_OFFLINE");
    }

    return {
      status: options.denied ? "DENIED" : "ALLOWED"
    };
  };

  const createAtomic = async args => {
    state.writes++;
    state.lastAtomic = args;

    if (options.atomicFailure) {
      throw new Error("DB_ERROR");
    }

    return {
      status: "CREATED",
      registrationIntentId: ID,
      email: args.email,
      bearerToken: TOKEN,
      expiresInSeconds: 900
    };
  };

  const adapter = createRegistrationIntentAdapter({
    pool,
    tokenSecret: SECRET,
    reserveRateLimit,
    createAtomic
  });

  return { adapter, state };
}

test("01 valid request creates intent", async () => {
  const { adapter, state } = setup();
  const result = await adapter.submit(request());

  assert.equal(result.statusCode, 201);
  assert.equal(result.body.status, "CREATED");
  assert.equal(result.body.registrationIntentId, ID);
  assert.equal(result.body.bearerToken, TOKEN);
  assert.equal(state.writes, 1);
});

test("02 limiter runs before database checkout", async () => {
  const { adapter, state } = setup();
  await adapter.submit(request());

  assert.equal(state.limits, 1);
  assert.equal(state.connections, 1);
  assert.equal(state.lastRateScope.email, "owner@gmail.com");
  assert.equal(state.lastRateScope.trustedIp, "127.0.0.1");
});

test("03 rate denial blocks intent insert", async () => {
  const { adapter, state } = setup({ denied: true });
  const result = await adapter.submit(request());

  assert.equal(result.statusCode, 429);
  assert.equal(state.connections, 0);
  assert.equal(state.writes, 0);
});

test("04 limiter error fails closed", async () => {
  const { adapter, state } = setup({
    limiterFailure: true
  });

  const result = await adapter.submit(request());

  assert.equal(result.statusCode, 503);
  assert.equal(state.connections, 0);
  assert.equal(state.writes, 0);
});

test("05 missing limiter rejected at construction", () => {
  assert.throws(
    () => createRegistrationIntentAdapter({
      pool: { connect: async () => ({}) },
      tokenSecret: SECRET
    }),
    /RATE_LIMIT_PROVIDER_REQUIRED/
  );
});

test("06 invalid Gmail blocked before limiter", async () => {
  const { adapter, state } = setup();

  const result = await adapter.submit(request({
    body: { email: "owner@example.com" }
  }));

  assert.equal(result.statusCode, 400);
  assert.equal(state.limits, 0);
  assert.equal(state.connections, 0);
});

test("07 untrusted IP format rejected", async () => {
  const { adapter, state } = setup();

  const result = await adapter.submit(request({
    trustedIp: "1.2.3.4, 5.6.7.8"
  }));

  assert.equal(result.statusCode, 400);
  assert.equal(state.limits, 0);
  assert.equal(state.connections, 0);
});

test("08 extra authority fields rejected", async () => {
  const { adapter, state } = setup();

  const result = await adapter.submit(request({
    body: {
      email: "owner@gmail.com",
      role: "ADMIN"
    }
  }));

  assert.equal(result.statusCode, 400);
  assert.equal(state.connections, 0);
});

test("09 PostgreSQL connection failure sanitized", async () => {
  const { adapter, state } = setup({
    connectionFailure: true
  });

  const result = await adapter.submit(request());

  assert.equal(result.statusCode, 503);
  assert.equal(state.writes, 0);
  assert.equal(
    JSON.stringify(result.body).includes("DB_OFFLINE"),
    false
  );
});

test("10 atomic failure releases client", async () => {
  const { adapter, state } = setup({
    atomicFailure: true
  });

  const result = await adapter.submit(request());

  assert.equal(result.statusCode, 503);
  assert.equal(state.releases, 1);
});

test("11 normalized email reaches atomic creator", async () => {
  const { adapter, state } = setup();

  await adapter.submit(request({
    body: { email: "  OWNER@GMAIL.COM  " }
  }));

  assert.equal(state.lastAtomic.email, "owner@gmail.com");
  assert.equal(state.lastAtomic.tokenSecret, SECRET);
});

test("12 success response is frozen and scoped", async () => {
  const { adapter } = setup();
  const result = await adapter.submit(request());

  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.body), true);
  assert.equal(result.body.success, true);
  assert.equal(
    Object.hasOwn(result.body, "tokenDigest"),
    false
  );
  assert.equal(
    Object.hasOwn(result.body, "tokenSecret"),
    false
  );
});