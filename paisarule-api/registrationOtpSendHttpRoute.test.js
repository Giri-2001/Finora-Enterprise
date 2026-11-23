"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Readable } = require("node:stream");

const {
  createRegistrationOtpSendHttpRoute
} = require("./registrationOtpSendHttpRoute");

const ID = "123e4567-e89b-42d3-a456-426614174000";
const CHALLENGE =
  "123e4567-e89b-42d3-a456-426614174001";
const TOKEN = "a".repeat(64);

const input = {
  registrationIntentId: ID,
  email: "owner@gmail.com"
};

function fixture(options = {}) {
  const state = {
    calls: 0,
    sent: null,
    code: null,
    headers: null,
    body: null
  };

  const service = {
    async send(payload) {
      state.calls++;
      state.sent = payload;

      if (options.throwError) {
        throw new Error("PRIVATE_RESEND_API_SECRET");
      }

      return options.result || {
        status: "OTP_SENT",
        challengeId: CHALLENGE
      };
    }
  };

  const route = createRegistrationOtpSendHttpRoute({
    service
  });

  const text = options.raw === undefined
    ? JSON.stringify(input)
    : options.raw;

  const req = Readable.from([
    Buffer.from(text)
  ]);

  req.url = options.url === undefined
    ? "/registration/otp/send"
    : options.url;

  req.method = options.method || "POST";

  req.socket = {
    remoteAddress:
      options.remoteAddress === undefined
        ? "127.0.0.1"
        : options.remoteAddress,
    localAddress:
      options.localAddress === undefined
        ? "127.0.0.1"
        : options.localAddress
  };

  req.headers = {
    "content-type": "application/json",
    authorization: "Bearer " + TOKEN,
    ...(options.headers || {})
  };

  const res = {
    writableEnded: false,
    writeHead(code, headers) {
      state.code = code;
      state.headers = headers;
    },
    end(body) {
      state.body = JSON.parse(body);
      this.writableEnded = true;
    }
  };

  return { route, req, res, state };
}

test("01 valid request sends through service", async () => {
  const { route, req, res, state } = fixture();

  assert.equal(await route.handle(req, res), true);
  assert.equal(state.code, 200);
  assert.equal(state.body.status, "OTP_SENT");
  assert.equal(state.body.challengeId, CHALLENGE);
  assert.equal(state.calls, 1);
});

test("02 trusted IP originates from socket", async () => {
  const { route, req, res, state } = fixture({
    headers: {
      "x-forwarded-for": "203.0.113.50"
    }
  });

  await route.handle(req, res);

  assert.equal(state.sent.trustedIp, "127.0.0.1");
  assert.equal(state.sent.bearerToken, TOKEN);
  assert.equal(state.sent.registrationIntentId, ID);
  assert.equal(state.sent.email, "owner@gmail.com");
});

test("03 non-loopback remote denied", async () => {
  const { route, req, res, state } = fixture({
    remoteAddress: "203.0.113.10"
  });

  await route.handle(req, res);

  assert.equal(state.code, 403);
  assert.equal(state.calls, 0);
});

test("04 non-loopback local address denied", async () => {
  const { route, req, res, state } = fixture({
    localAddress: "192.0.2.10"
  });

  await route.handle(req, res);

  assert.equal(state.code, 403);
  assert.equal(state.calls, 0);
});

test("05 unrelated path not consumed", async () => {
  const { route, req, res, state } = fixture({
    url: "/registration/other"
  });

  assert.equal(await route.handle(req, res), false);
  assert.equal(state.calls, 0);
  assert.equal(state.code, null);
});

test("06 GET and query string rejected", async () => {
  for (const options of [
    { method: "GET" },
    { url: "/registration/otp/send?otp=123456" }
  ]) {
    const { route, req, res, state } = fixture(options);

    await route.handle(req, res);

    assert.equal(state.calls, 0);
    assert.ok([400, 405].includes(state.code));
  }
});

test("07 malformed JSON and client OTP rejected", async () => {
  for (const raw of [
    "{bad-json",
    JSON.stringify({ ...input, otpCode: "123456" })
  ]) {
    const { route, req, res, state } =
      fixture({ raw });

    await route.handle(req, res);

    assert.equal(state.code, 400);
    assert.equal(state.calls, 0);
  }
});

test("08 streaming body limit enforced", async () => {
  const { route, req, res, state } = fixture({
    raw: JSON.stringify({
      ...input,
      padding: "X".repeat(2000)
    })
  });

  await route.handle(req, res);

  assert.equal(state.code, 413);
  assert.equal(state.calls, 0);
});

test("09 pending outcome does not claim sent", async () => {
  const { route, req, res, state } = fixture({
    result: {
      status: "DELIVERY_CONFIRMATION_PENDING"
    }
  });

  await route.handle(req, res);

  assert.equal(state.code, 202);
  assert.equal(
    state.body.status,
    "DELIVERY_CONFIRMATION_PENDING"
  );
  assert.equal(state.body.success, false);
  assert.equal(
    Object.hasOwn(state.body, "challengeId"),
    false
  );
});

test("10 service exception is sanitized", async () => {
  const { route, req, res, state } = fixture({
    throwError: true
  });

  await route.handle(req, res);

  assert.equal(state.code, 503);
  assert.equal(
    JSON.stringify(state.body)
      .includes("PRIVATE_RESEND_API_SECRET"),
    false
  );
});

test("11 invalid service success rejected", async () => {
  const { route, req, res, state } = fixture({
    result: {
      status: "OTP_SENT",
      challengeId: "bad-challenge"
    }
  });

  await route.handle(req, res);

  assert.equal(state.code, 503);
  assert.equal(state.body.success, false);
});

test("12 response excludes secrets and disables cache", async () => {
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
    JSON.stringify(state.body).includes(TOKEN),
    false
  );
  assert.equal(
    JSON.stringify(state.body).includes("123456"),
    false
  );
});