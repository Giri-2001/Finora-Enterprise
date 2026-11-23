"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Readable } = require("node:stream");

const {
  createCloudAdminAuthHttp
} = require("./paisaruleCloudAdminAuthHttp");

const LOGIN = "/admin/v1/auth/login";
const DISCONNECT = "/admin/v1/auth/disconnect";
const token = "a".repeat(64);
const proof = "b".repeat(64);

function request(path, method = "POST", body, headers = {}) {
  const chunks = body === undefined
    ? []
    : [typeof body === "string" ? body : JSON.stringify(body)];

  const req = Readable.from(chunks);
  req.url = path;
  req.method = method;
  req.headers = headers;
  return req;
}

function response() {
  return {
    status: 0,
    headers: {},
    body: null,
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
    },
    end(body) {
      this.body = JSON.parse(body);
    }
  };
}

function service() {
  return {
    login: async () => ({
      success: true,
      token,
      sessionId: "test-session",
      expiresAt: new Date(
        Date.now() + 1800000
      ).toISOString()
    }),
    disconnect: async () => ({
      success: true
    })
  };
}

test("Auth routes disabled by default", async () => {
  const handler = createCloudAdminAuthHttp();
  const res = response();

  assert.equal(await handler(
    request(LOGIN),
    res, LOGIN
  ), true);

  assert.equal(res.status, 503);
});

test("Owner routes remain untouched", async () => {
  const handler = createCloudAdminAuthHttp();
  const res = response();

  assert.equal(await handler(
    request("/registration/username"),
    res,
    "/registration/username"
  ), false);

  assert.equal(res.status, 0);
});

test("Activation requires complete service", () => {
  assert.throws(() =>
    createCloudAdminAuthHttp({ enabled: true })
  );
});

test("GET cannot perform login", async () => {
  const handler = createCloudAdminAuthHttp({
    enabled: true, service: service()
  });
  const res = response();

  await handler(
    request(LOGIN, "GET"),
    res, LOGIN
  );

  assert.equal(res.status, 405);
});

test("Untrusted browser origin rejected", async () => {
  const handler = createCloudAdminAuthHttp({
    enabled: true, service: service(),
    allowedOrigins: ["https://paisarule.com"]
  });
  const res = response();

  await handler(
    request(LOGIN, "POST", {}, {
      origin: "https://untrusted.example",
      "content-type": "application/json"
    }),
    res, LOGIN
  );

  assert.equal(res.status, 403);
});

test("Malformed login input rejected", async () => {
  const handler = createCloudAdminAuthHttp({
    enabled: true, service: service()
  });
  const res = response();

  await handler(
    request(LOGIN, "POST", {
      pin: "123",
      identityProof: proof
    }, {
      "content-type": "application/json"
    }),
    res, LOGIN
  );

  assert.equal(res.status, 400);
});

test("Valid login delegates to Cloud service", async () => {
  let calls = 0;

  const s = service();
  const original = s.login;

  s.login = async input => {
    calls++;
    assert.equal(input.pin, "1234567890");
    return original(input);
  };

  const handler = createCloudAdminAuthHttp({
    enabled: true, service: s
  });
  const res = response();

  await handler(
    request(LOGIN, "POST", {
      pin: "1234567890",
      identityProof: proof
    }, {
      "content-type": "application/json"
    }),
    res, LOGIN
  );

  assert.equal(res.status, 200);
  assert.equal(calls, 1);
  assert.equal(res.body.token, token);
  assert.equal(res.headers["Cache-Control"], "no-store");
});

test("Disconnect requires valid Bearer token", async () => {
  const handler = createCloudAdminAuthHttp({
    enabled: true, service: service()
  });
  const res = response();

  await handler(
    request(DISCONNECT),
    res, DISCONNECT
  );

  assert.equal(res.status, 401);
});

test("Disconnect revokes Cloud session", async () => {
  let received = "";

  const s = service();
  s.disconnect = async value => {
    received = value;
    return { success: true };
  };

  const handler = createCloudAdminAuthHttp({
    enabled: true, service: s
  });
  const res = response();

  await handler(
    request(DISCONNECT, "POST", undefined, {
      authorization: "Bearer " + token
    }),
    res, DISCONNECT
  );

  assert.equal(res.status, 200);
  assert.equal(received, token);
});

test("Unconfirmed disconnect fails closed", async () => {
  const s = service();
  s.disconnect = async () => ({ success: false });

  const handler = createCloudAdminAuthHttp({
    enabled: true, service: s
  });
  const res = response();

  await handler(
    request(DISCONNECT, "POST", undefined, {
      authorization: "Bearer " + token
    }),
    res, DISCONNECT
  );

  assert.equal(res.status, 503);
});

test("Oversized login body rejected", async () => {
  const handler = createCloudAdminAuthHttp({
    enabled: true, service: service()
  });
  const res = response();

  await handler(
    request(LOGIN, "POST", "x".repeat(6000), {
      "content-type": "application/json"
    }),
    res, LOGIN
  );

  assert.equal(res.status, 413);
});