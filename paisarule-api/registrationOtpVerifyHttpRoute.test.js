"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Readable } = require("node:stream");

const {
  createRegistrationOtpVerifyHttpRoute
} = require("./registrationOtpVerifyHttpRoute");

const TOKEN = "a".repeat(64);

const validBody = {
  registrationIntentId:
    "123e4567-e89b-42d3-a456-426614174000",
  email: "owner@gmail.com",
  challengeId:
    "123e4567-e89b-42d3-a456-426614174001",
  otpCode: "012345"
};

function fixture(options = {}) {
  const state = {
    calls: 0,
    adapterInput: null,
    code: null,
    headers: null,
    output: null
  };

  const adapter = {
    async submit(value) {
      state.calls++;
      state.adapterInput = value;

      if (options.throwError) {
        throw new Error("PRIVATE_DB_SECRET");
      }

      return options.result || {
        statusCode: 200,
        body: {
          success: true,
          status: "OTP_VERIFIED"
        }
      };
    }
  };

  const route = createRegistrationOtpVerifyHttpRoute({
    adapter
  });

  const raw = options.raw === undefined
    ? JSON.stringify(validBody)
    : options.raw;

  const bytes = Buffer.from(raw);

  const req = Readable.from([bytes]);

  req.method = options.method || "POST";
  req.url = options.url || "/registration/otp/verify";
  req.headers = {
    "content-type": "application/json",
    authorization: "Bearer " + TOKEN,
    ...options.headers
  };

  const res = {
    writableEnded: false,
    writeHead(code, headers) {
      state.code = code;
      state.headers = headers;
    },
    end(body) {
      state.output = JSON.parse(body);
      this.writableEnded = true;
    }
  };

  return { route, req, res, state };
}

test("01 valid request reaches adapter", async () => {
  const { route, req, res, state } = fixture();

  assert.equal(await route.handle(req, res), true);
  assert.equal(state.code, 200);
  assert.equal(state.output.status, "OTP_VERIFIED");
  assert.equal(state.calls, 1);
  assert.deepEqual(state.adapterInput.body, validBody);
});

test("02 Authorization passed separately", async () => {
  const { route, req, res, state } = fixture();

  await route.handle(req, res);

  assert.equal(
    state.adapterInput.authorization,
    "Bearer " + TOKEN
  );

  assert.equal(
    Object.hasOwn(
      state.adapterInput.body,
      "bearerToken"
    ),
    false
  );
});

test("03 nonmatching route not consumed", async () => {
  const { route, req, res, state } = fixture({
    url: "/registration/other"
  });

  assert.equal(await route.handle(req, res), false);
  assert.equal(state.calls, 0);
  assert.equal(state.code, null);
});

test("04 GET method rejected before adapter", async () => {
  const { route, req, res, state } = fixture({
    method: "GET"
  });

  await route.handle(req, res);

  assert.equal(state.code, 405);
  assert.equal(state.calls, 0);
});

test("05 query string blocked", async () => {
  const { route, req, res, state } = fixture({
    url: "/registration/otp/verify?otp=123456"
  });

  await route.handle(req, res);

  assert.equal(state.code, 400);
  assert.equal(state.calls, 0);
});

test("06 malformed JSON blocked", async () => {
  const { route, req, res, state } = fixture({
    raw: "{invalid-json"
  });

  await route.handle(req, res);

  assert.equal(state.code, 400);
  assert.equal(state.calls, 0);
});

test("07 body over 2048 blocked", async () => {
  const { route, req, res, state } = fixture({
    raw: JSON.stringify({
      ...validBody,
      extra: "X".repeat(2500)
    })
  });

  await route.handle(req, res);

  assert.equal(state.code, 413);
  assert.equal(state.calls, 0);
});

test("08 adapter exception sanitized", async () => {
  const { route, req, res, state } = fixture({
    throwError: true
  });

  await route.handle(req, res);

  assert.equal(state.code, 503);
  assert.equal(
    JSON.stringify(state.output)
      .includes("PRIVATE_DB_SECRET"),
    false
  );
});

test("09 unexpected adapter success rejected", async () => {
  const { route, req, res, state } = fixture({
    result: {
      statusCode: 200,
      body: {
        status: "OTP_NOT_VERIFIED"
      }
    }
  });

  await route.handle(req, res);

  assert.equal(state.code, 503);
  assert.equal(
    state.output.status,
    "OTP_VERIFY_UNAVAILABLE"
  );
});

test("10 response headers disable caching", async () => {
  const { route, req, res, state } = fixture();

  await route.handle(req, res);

  assert.equal(
    state.headers["Cache-Control"],
    "no-store"
  );
  assert.equal(
    state.headers["X-Content-Type-Options"],
    "nosniff"
  );
  assert.equal(
    JSON.stringify(state.output).includes(TOKEN),
    false
  );
  assert.equal(
    JSON.stringify(state.output).includes("012345"),
    false
  );
});