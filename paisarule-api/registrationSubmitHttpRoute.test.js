"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Readable } = require("node:stream");

const {
  createRegistrationSubmitHttpRoute
} = require("./registrationSubmitHttpRoute");

const ROUTE = "/registration/applications/submit";
const ID1 = "123e4567-e89b-42d3-a456-426614174000";
const ID2 = "123e4567-e89b-42d3-a456-426614174001";
const ID3 = "123e4567-e89b-42d3-a456-426614174002";
const ID4 = "123e4567-e89b-42d3-a456-426614174003";

function payload() {
  return JSON.stringify({
    registrationIntentId: ID1,
    email: "owner@gmail.com",
    challengeId: ID2,
    bearerToken: "a".repeat(64)
  });
}

function request(options = {}) {
  const body = options.body === undefined
    ? payload()
    : options.body;

  const headers = options.headers || {
    "content-type": "application/json"
  };

  const rawHeaders = options.rawHeaders ||
    Object.entries(headers).flatMap(
      ([key, value]) => [key, value]
    );

  const req = Readable.from([
    Buffer.from(body)
  ]);

  req.method = options.method || "POST";
  req.url = options.url || ROUTE;
  req.headers = headers;
  req.rawHeaders = rawHeaders;

  return req;
}

function response() {
  return {
    headers: {},
    headersSent: false,
    writableEnded: false,
    statusCode: null,
    body: null,
    setHeader(key, value) {
      this.headers[key.toLowerCase()] = value;
    },
    writeHead(status, headers) {
      this.statusCode = status;
      Object.assign(this.headers, headers);
      this.headersSent = true;
    },
    end(body) {
      this.body = body || "";
      this.writableEnded = true;
    },
    json() {
      return JSON.parse(this.body);
    }
  };
}

function setup(customSubmit) {
  const state = {
    calls: 0,
    input: null
  };

  const adapter = {
    async submit(input) {
      state.calls++;
      state.input = input;

      if (customSubmit) return customSubmit(input);

      return {
        statusCode: 201,
        body: {
          success: true,
          status: "PENDING",
          registrationIntentId: ID1,
          businessId: ID3,
          branchId: ID4
        }
      };
    }
  };

  return {
    route: createRegistrationSubmitHttpRoute({ adapter }),
    state
  };
}

async function execute(route, req) {
  const res = response();
  const handled = await route.handle(req, res);
  return { handled, res };
}

test("01 adapter required", () => {
  assert.throws(
    () => createRegistrationSubmitHttpRoute(),
    /SECURE_SUBMIT_ADAPTER_REQUIRED/
  );
});

test("02 valid POST forwarded to adapter", async () => {
  const { route, state } = setup();
  const result = await execute(route, request());

  assert.equal(result.handled, true);
  assert.equal(result.res.statusCode, 201);
  assert.equal(result.res.json().status, "PENDING");
  assert.equal(state.calls, 1);
  assert.equal(state.input.body.email, "owner@gmail.com");
});

test("03 unrelated route not intercepted", async () => {
  const { route, state } = setup();
  const result = await execute(
    route,
    request({ url: "/health" })
  );

  assert.equal(result.handled, false);
  assert.equal(state.calls, 0);
});

test("04 GET rejected without adapter", async () => {
  const { route, state } = setup();
  const result = await execute(
    route,
    request({ method: "GET" })
  );

  assert.equal(result.res.statusCode, 405);
  assert.equal(state.calls, 0);
});

test("05 query string rejected", async () => {
  const { route, state } = setup();
  const result = await execute(
    route,
    request({ url: ROUTE + "?admin=true" })
  );

  assert.equal(result.res.statusCode, 400);
  assert.equal(state.calls, 0);
});

test("06 malformed JSON rejected", async () => {
  const { route, state } = setup();
  const result = await execute(
    route,
    request({ body: "{invalid" })
  );

  assert.equal(result.res.statusCode, 400);
  assert.equal(state.calls, 0);
});

test("07 oversized body rejected", async () => {
  const { route, state } = setup();
  const result = await execute(
    route,
    request({ body: "x".repeat(8193) })
  );

  assert.equal(result.res.statusCode, 413);
  assert.equal(state.calls, 0);
});

test("08 invalid content type rejected", async () => {
  const { route, state } = setup();
  const result = await execute(
    route,
    request({
      headers: { "content-type": "text/plain" }
    })
  );

  assert.equal(result.res.statusCode, 400);
  assert.equal(state.calls, 0);
});

test("09 duplicate content type rejected", async () => {
  const { route, state } = setup();
  const result = await execute(
    route,
    request({
      rawHeaders: [
        "content-type", "application/json",
        "Content-Type", "application/json"
      ]
    })
  );

  assert.equal(result.res.statusCode, 400);
  assert.equal(state.calls, 0);
});

test("10 conflicting transfer headers rejected", async () => {
  const { route, state } = setup();

  const result = await execute(
    route,
    request({
      headers: {
        "content-type": "application/json",
        "content-length": String(
          Buffer.byteLength(payload())
        ),
        "transfer-encoding": "chunked"
      }
    })
  );

  assert.equal(result.res.statusCode, 400);
  assert.equal(state.calls, 0);
});

test("11 wrong content length rejected", async () => {
  const { route, state } = setup();

  const result = await execute(
    route,
    request({
      headers: {
        "content-type": "application/json",
        "content-length": "2"
      }
    })
  );

  assert.equal(result.res.statusCode, 400);
  assert.equal(state.calls, 0);
});

test("12 adapter error sanitized", async () => {
  const { route } = setup(async () => {
    throw new Error("PRIVATE_SECRET_ERROR");
  });

  const result = await execute(route, request());

  assert.equal(result.res.statusCode, 503);
  assert.equal(
    result.res.body.includes("PRIVATE_SECRET_ERROR"),
    false
  );
});

test("13 invalid adapter success rejected", async () => {
  const { route } = setup(async () => ({
    statusCode: 201,
    body: {
      success: true,
      status: "APPROVED"
    }
  }));

  const result = await execute(route, request());

  assert.equal(result.res.statusCode, 503);
});

test("14 response prevents caching", async () => {
  const { route } = setup();
  const result = await execute(route, request());

  assert.equal(
    result.res.headers["Cache-Control"],
    "no-store"
  );
  assert.equal(
    result.res.headers["X-Content-Type-Options"],
    "nosniff"
  );
});