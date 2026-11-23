"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { PassThrough } = require("node:stream");

const {
  ROUTE,
  MAX_BODY_BYTES,
  createOwnerPasswordSetupHttpRoute
} = require("./ownerPasswordSetupHttpRoute");

const ORIGIN = "https://paisarule.com";
const TOKEN = "A".repeat(43);
const PASSWORD = "Owner#Secure2026";

function setup(options = {}) {
  const calls = [];

  const handle = createOwnerPasswordSetupHttpRoute({
    enabled: options.enabled === true,
    activationReady: options.ready === true,
    allowedOrigin: ORIGIN,

    pool: {
      async connect() {
        throw new Error("MOCK_POOL_NOT_FOR_USE");
      }
    },

    async rateLimit() {
      calls.push("rateLimit");

      if (options.rateLimitThrows) {
        throw new Error("MOCK_LIMITER_ERROR");
      }

      return options.rateLimited !== true;
    },

    async activate(request) {
      calls.push("activate");

      assert.equal(request.token, TOKEN);
      assert.equal(request.password, PASSWORD);

      if (options.activationThrows) {
        throw new Error("MOCK_DB_FAILURE");
      }

      return options.activationFails
        ? {
            success: false,
            status: "INVALID_OR_EXPIRED_SETUP"
          }
        : {
            success: true,
            status: "OWNER_ACTIVATED"
          };
    }
  });

  return { handle, calls };
}

async function request(options = {}) {
  const state = setup(options);

  const req = new PassThrough();

  req.url = options.url || ROUTE;
  req.method = options.method || "POST";

  req.headers = {
    origin: options.origin === undefined
      ? ORIGIN
      : options.origin,
    "content-type":
      options.contentType || "application/json"
  };

  const output = {
    status: null,
    headers: null,
    body: null
  };

  const res = {
    writeHead(status, headers) {
      output.status = status;
      output.headers = headers;
    },

    end(body) {
      output.body = JSON.parse(body);
    }
  };

  const payload = options.payload === undefined
    ? {
        token: TOKEN,
        password: PASSWORD,
        confirmPassword: PASSWORD
      }
    : options.payload;

  const raw = typeof payload === "string"
    ? payload
    : JSON.stringify(payload);

  req.end(raw);

  await state.handle(req, res);

  return {
    ...output,
    calls: state.calls
  };
}

test("01 default disabled", async () => {
  const r = await request();

  assert.equal(r.status, 503);
  assert.deepEqual(r.calls, []);
});

test("02 readiness required", async () => {
  const r = await request({
    enabled: true
  });

  assert.equal(r.status, 503);
});

test("03 correct setup returns success", async () => {
  const r = await request({
    enabled: true,
    ready: true
  });

  assert.equal(r.status, 200);

  assert.deepEqual(r.body, {
    success: true,
    status: "PASSWORD_SETUP_COMPLETE"
  });

  assert.deepEqual(r.calls, [
    "rateLimit",
    "activate"
  ]);
});

test("04 wrong origin rejected", async () => {
  const r = await request({
    enabled: true,
    ready: true,
    origin: "https://other.example"
  });

  assert.equal(r.status, 403);
  assert.deepEqual(r.calls, []);
});

test("05 rate limit blocks activation", async () => {
  const r = await request({
    enabled: true,
    ready: true,
    rateLimited: true
  });

  assert.equal(r.status, 429);
  assert.deepEqual(r.calls, ["rateLimit"]);
});

test("06 rate limiter error fails closed", async () => {
  const r = await request({
    enabled: true,
    ready: true,
    rateLimitThrows: true
  });

  assert.equal(r.status, 503);
});

test("07 mismatched passwords denied", async () => {
  const r = await request({
    enabled: true,
    ready: true,
    payload: {
      token: TOKEN,
      password: PASSWORD,
      confirmPassword: "Another#Secure2026"
    }
  });

  assert.equal(r.status, 400);
  assert.equal(r.calls.includes("activate"), false);
});

test("08 invalid setup token denied", async () => {
  const r = await request({
    enabled: true,
    ready: true,
    payload: {
      token: "invalid",
      password: PASSWORD,
      confirmPassword: PASSWORD
    }
  });

  assert.equal(r.status, 400);
  assert.equal(r.calls.includes("activate"), false);
});

test("09 additional JSON fields denied", async () => {
  const r = await request({
    enabled: true,
    ready: true,
    payload: {
      token: TOKEN,
      password: PASSWORD,
      confirmPassword: PASSWORD,
      role: "ADMIN"
    }
  });

  assert.equal(r.status, 400);
  assert.equal(r.calls.includes("activate"), false);
});

test("10 oversized body denied", async () => {
  const r = await request({
    enabled: true,
    ready: true,
    payload: "x".repeat(MAX_BODY_BYTES + 1)
  });

  assert.equal(r.status, 413);
  assert.equal(r.calls.includes("activate"), false);
});

test("11 expired token response is generic", async () => {
  const r = await request({
    enabled: true,
    ready: true,
    activationFails: true
  });

  assert.equal(r.status, 400);

  assert.equal(
    r.body.error,
    "PASSWORD_SETUP_UNAVAILABLE_OR_INVALID"
  );
});

test("12 database error does not leak secrets", async () => {
  const r = await request({
    enabled: true,
    ready: true,
    activationThrows: true
  });

  assert.equal(r.status, 400);

  const response = JSON.stringify(r.body);

  assert.equal(response.includes(TOKEN), false);
  assert.equal(response.includes(PASSWORD), false);
  assert.equal(response.includes("MOCK_DB"), false);
});

test("13 route and method restricted", async () => {
  const wrongMethod = await request({
    enabled: true,
    ready: true,
    method: "GET"
  });

  assert.equal(wrongMethod.status, 405);

  const wrongPath = await request({
    enabled: true,
    ready: true,
    url: "/registration/owner/other"
  });

  assert.equal(wrongPath.status, 404);
});

test("14 no-store response protection", async () => {
  const r = await request({
    enabled: true,
    ready: true
  });

  assert.equal(r.headers["Cache-Control"], "no-store");
  assert.equal(
    r.headers["Referrer-Policy"],
    "no-referrer"
  );
});

test("15 invalid JSON rejected", async () => {
  const r = await request({
    enabled: true,
    ready: true,
    payload: "{not-json"
  });

  assert.equal(r.status, 400);
  assert.equal(r.calls.includes("activate"), false);
});