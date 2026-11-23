"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  ROUTES,
  createRegistrationPublicSecurityGate
} = require("./registrationPublicSecurityGate");

function response() {
  return {
    writableEnded: false,
    statusCode: null,
    headers: {},
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    body: "",
    writeHead(status) {
      this.statusCode = status;
    },
    end(body = "") {
      this.body = body;
      this.writableEnded = true;
    }
  };
}

function request(overrides = {}) {
  return {
    method: "POST",
    url: "/registration/intents",
    headers: {
      host: "api.paisarule.com",
      origin: "https://paisarule.com",
      "content-type": "application/json"
    },
    ...overrides
  };
}

function gateway(enabled, counters) {
  const handlers = Object.fromEntries(
    ROUTES.map(path => [
      path,
      {
        handle: async () => {
          counters.calls++;
          return true;
        }
      }
    ])
  );

  return createRegistrationPublicSecurityGate({
    handlers,
    enabled
  });
}

test("disabled by default", async () => {
  const count = { calls: 0 };
  const gate = gateway(false, count);
  const res = response();

  await gate.handle(request(), res, "/registration/intents");

  assert.equal(res.statusCode, 503);
  assert.equal(count.calls, 0);
});

test("rejects foreign origin", async () => {
  const count = { calls: 0 };
  const gate = gateway(true, count);
  const res = response();

  await gate.handle(
    request({
      headers: {
        host: "api.paisarule.com",
        origin: "https://untrusted.example",
        "content-type": "application/json"
      }
    }),
    res,
    "/registration/intents"
  );

  assert.equal(res.statusCode, 403);
  assert.equal(count.calls, 0);
});

test("rejects wrong host", async () => {
  const count = { calls: 0 };
  const gate = gateway(true, count);
  const res = response();

  await gate.handle(
    request({
      headers: {
        host: "untrusted.example",
        origin: "https://paisarule.com",
        "content-type": "application/json"
      }
    }),
    res,
    "/registration/intents"
  );

  assert.equal(res.statusCode, 403);
  assert.equal(count.calls, 0);
});

test("rejects GET", async () => {
  const count = { calls: 0 };
  const gate = gateway(true, count);
  const res = response();

  await gate.handle(
    request({ method: "GET" }),
    res,
    "/registration/intents"
  );

  assert.equal(res.statusCode, 405);
  assert.equal(count.calls, 0);
});

test("rejects invalid content type", async () => {
  const count = { calls: 0 };
  const gate = gateway(true, count);
  const res = response();

  await gate.handle(
    request({
      headers: {
        host: "api.paisarule.com",
        origin: "https://paisarule.com",
        "content-type": "text/plain"
      }
    }),
    res,
    "/registration/intents"
  );

  assert.equal(res.statusCode, 415);
  assert.equal(count.calls, 0);
});

test("rejects unexpected query string", async () => {
  const count = { calls: 0 };
  const gate = gateway(true, count);
  const res = response();

  await gate.handle(
    request({ url: "/registration/intents?debug=1" }),
    res,
    "/registration/intents"
  );

  assert.equal(res.statusCode, 400);
  assert.equal(count.calls, 0);
});

test("accepts permitted requests for all routes", async () => {
  const count = { calls: 0 };
  const gate = gateway(true, count);

  for (const path of ROUTES) {
    const res = response();

    const handled = await gate.handle(
      request({ url: path }),
      res,
      path
    );

    assert.equal(handled, true);
    assert.equal(res.statusCode, null);
  }

  assert.equal(count.calls, 4);
});

test("ignores unrelated routes", async () => {
  const count = { calls: 0 };
  const gate = gateway(true, count);
  const res = response();

  const handled = await gate.handle(
    request(),
    res,
    "/health"
  );

  assert.equal(handled, false);
  assert.equal(count.calls, 0);
});
test("accepts valid browser preflight", async () => {
  const count = { calls: 0 };
  const gate = gateway(true, count);
  const res = response();

  const req = request({
    method: "OPTIONS",
    headers: {
      host: "api.paisarule.com",
      origin: "https://paisarule.com",
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type"
    }
  });

  await gate.handle(req, res, "/registration/intents");

  assert.equal(res.statusCode, 204);
  assert.equal(
    res.headers["access-control-allow-origin"],
    "https://paisarule.com"
  );
  assert.equal(count.calls, 0);
});

test("rejects unauthorized browser preflight", async () => {
  const count = { calls: 0 };
  const gate = gateway(true, count);
  const res = response();

  const req = request({
    method: "OPTIONS",
    headers: {
      host: "api.paisarule.com",
      origin: "https://untrusted.example",
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type"
    }
  });

  await gate.handle(req, res, "/registration/intents");

  assert.equal(res.statusCode, 403);
  assert.equal(count.calls, 0);
});

test("authorized POST sets browser CORS header", async () => {
  const count = { calls: 0 };
  const gate = gateway(true, count);
  const res = response();

  await gate.handle(
    request(),
    res,
    "/registration/intents"
  );

  assert.equal(
    res.headers["access-control-allow-origin"],
    "https://paisarule.com"
  );
  assert.equal(count.calls, 1);
});