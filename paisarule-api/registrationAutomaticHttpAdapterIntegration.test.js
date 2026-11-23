"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationAutomaticSubmitHttpRoute
} = require("./registrationAutomaticSubmitHttpRoute");

const {
  createRegistrationAutomaticSubmitAdapter
} = require("./registrationAutomaticSubmitAdapter");

const ROUTE = "/registration/automatic/submit";

const ID = "123e4567-e89b-42d3-a456-426614174000";
const CHALLENGE = "123e4567-e89b-42d3-a456-426614174001";

const TOKEN_SECRET =
  "r83-trusted-intent-secret-minimum-32-characters";

const RATE_SECRET =
  "r83-separate-rate-secret-minimum-32-characters";

function body() {
  return {
    registrationIntentId: ID,
    email: "owner@gmail.com",
    challengeId: CHALLENGE,
    bearerToken: "a".repeat(64),
    profile: {
      businessName: "R83 Finance",
      branchArea: "Test Branch",
      ownerName: "Test Owner",
      whatsapp: "9876543210",
      username: "r83owner"
    },
    password: "StrongPassword123!",
    confirmPassword: "StrongPassword123!"
  };
}

function makeRequest(payload, options = {}) {
  const raw = typeof payload === "string"
    ? payload
    : JSON.stringify(payload);

  const data = Buffer.from(raw);

  return {
    method: options.method || "POST",
    url: options.url || ROUTE,
    headers: {
      "content-type": "application/json",
      "content-length": String(data.length)
    },
    rawHeaders: [
      "Content-Type", "application/json",
      "Content-Length", String(data.length)
    ],
    async *[Symbol.asyncIterator]() {
      yield data;
    }
  };
}

function makeResponse() {
  return {
    headersSent: false,
    writableEnded: false,
    statusCode: null,
    headers: {},
    body: null,

    setHeader(name, value) {
      this.headers[name] = value;
    },

    writeHead(code, headers) {
      this.statusCode = code;
      this.headers = {
        ...this.headers,
        ...headers
      };
      this.headersSent = true;
    },

    end(data) {
      this.writableEnded = true;

      if (data !== undefined) {
        this.body = JSON.parse(data);
      }
    }
  };
}

function createRoute(executeIntegration) {
  let databaseConnections = 0;

  const pool = {
    connect() {
      databaseConnections++;
      throw new Error("REAL_DATABASE_MUST_NOT_CONNECT");
    }
  };

  const adapter =
    createRegistrationAutomaticSubmitAdapter({
      pool,
      tokenSecret: TOKEN_SECRET,
      rateSecret: RATE_SECRET,
      executeIntegration
    });

  return {
    route:
      createRegistrationAutomaticSubmitHttpRoute({
        adapter
      }),

    getDatabaseConnections() {
      return databaseConnections;
    }
  };
}

async function invoke(fixture, payload, options) {
  const req = makeRequest(payload, options);
  const res = makeResponse();

  const handled = await fixture.route.handle(req, res);

  return { handled, res };
}

test("valid seven-field request reaches coordinator once", async () => {
  let calls = 0;
  let received;

  const fixture = createRoute(async (args) => {
    calls++;
    received = args;

    return {
      success: true,
      status: "REGISTRATION_COMMITTED",
      registrationIntentId: ID
    };
  });

  const { handled, res } =
    await invoke(fixture, body());

  assert.equal(handled, true);
  assert.equal(calls, 1);
  assert.equal(res.statusCode, 201);

  assert.deepEqual(res.body, {
    success: true,
    status: "SELF_REGISTERED",
    registrationIntentId: ID,
    accessStatus: "LOCKED"
  });

  assert.equal(
    received.finalSaveArgs.tokenSecret,
    TOKEN_SECRET
  );

  assert.equal(
    received.finalSaveArgs.rateSecret,
    RATE_SECRET
  );

  assert.equal(
    received.finalSaveArgs.bearerToken,
    "a".repeat(64)
  );

  assert.equal(received.password, "StrongPassword123!");
  assert.equal(typeof received.initializeSubscription, "function");

  assert.equal(fixture.getDatabaseConnections(), 0);
});

test("password mismatch is rejected before coordinator", async () => {
  let calls = 0;

  const fixture = createRoute(async () => {
    calls++;
    throw new Error("MUST_NOT_RUN");
  });

  const payload = body();
  payload.confirmPassword = "DifferentPassword123!";

  const { res } = await invoke(fixture, payload);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, "PASSWORD_MISMATCH");
  assert.equal(calls, 0);
  assert.equal(fixture.getDatabaseConnections(), 0);
});

test("extra client secret is rejected before coordinator", async () => {
  let calls = 0;

  const fixture = createRoute(async () => {
    calls++;
  });

  const payload = body();
  payload.tokenSecret = "CLIENT_MUST_NOT_OVERRIDE";

  const { res } = await invoke(fixture, payload);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.success, false);
  assert.equal(calls, 0);
});

test("GET and query strings never reach coordinator", async () => {
  let calls = 0;

  const fixture = createRoute(async () => {
    calls++;
  });

  const getResult = await invoke(
    fixture,
    body(),
    { method: "GET" }
  );

  const queryResult = await invoke(
    fixture,
    body(),
    { url: ROUTE + "?unexpected=1" }
  );

  assert.equal(getResult.res.statusCode, 405);
  assert.equal(queryResult.res.statusCode, 400);
  assert.equal(calls, 0);
});

test("malformed JSON never reaches coordinator", async () => {
  let calls = 0;

  const fixture = createRoute(async () => {
    calls++;
  });

  const { res } = await invoke(fixture, "{invalid");

  assert.equal(res.statusCode, 400);
  assert.equal(calls, 0);
});

test("coordinator failure cannot report registration success", async () => {
  let calls = 0;

  const fixture = createRoute(async () => {
    calls++;

    return {
      success: false,
      status: "REGISTRATION_FAILED_OR_UNCONFIRMED"
    };
  });

  const { res } = await invoke(fixture, body());

  assert.equal(calls, 1);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.success, false);
  assert.equal(fixture.getDatabaseConnections(), 0);
});

test("committed identity mismatch cannot report success", async () => {
  const fixture = createRoute(async () => ({
    success: true,
    status: "REGISTRATION_COMMITTED",
    registrationIntentId:
      "123e4567-e89b-42d3-a456-426614174099"
  }));

  const { res } = await invoke(fixture, body());

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.success, false);
});

test("internal exceptions do not leak sensitive errors", async () => {
  const fixture = createRoute(async () => {
    throw new Error(
      "PRIVATE_SQL_SECRET_SHOULD_NOT_APPEAR"
    );
  });

  const { res } = await invoke(fixture, body());

  assert.equal(res.statusCode, 503);
  assert.equal(res.body.success, false);

  const serialized = JSON.stringify(res.body);

  assert.equal(
    serialized.includes("PRIVATE_SQL_SECRET"),
    false
  );

  assert.equal(
    serialized.includes("StrongPassword123"),
    false
  );

  assert.equal(fixture.getDatabaseConnections(), 0);
});