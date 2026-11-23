"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { Readable } = require("node:stream");
const { createRegistrationProductionOtpSendRoute } =
  require("./registrationProductionOtpSendRoute");

const id = "123e4567-e89b-42d3-a456-426614174000";
const challenge = "123e4567-e89b-42d3-a456-426614174001";

async function run(options = {}) {
  const calls = [];
  const service = { async send(data) {
    calls.push(data);
    return { status: "OTP_SENT", challengeId: challenge };
  }};
  const trustedIngress = options.noIngress ? null : {
    resolve: () => options.ip === undefined ? "203.0.113.10" : options.ip
  };
  const route = createRegistrationProductionOtpSendRoute({
    service, trustedIngress, enabled: options.enabled === true
  });
  const raw = options.raw === undefined
    ? JSON.stringify({ registrationIntentId: id, email: "owner@gmail.com" })
    : options.raw;
  const req = Readable.from([Buffer.from(raw)]);
  req.url = options.url || "/registration/otp/send";
  req.method = options.method || "POST";
  req.headers = {
    "content-type": "application/json",
    authorization: "Bearer " + "a".repeat(64),
    ...(options.headers || {})
  };
  const response = { writableEnded: false, code: null, body: null,
    writeHead(code) { this.code = code; },
    end(body) {
      this.body = JSON.parse(body);
      this.writableEnded = true;
    }
  };
  await route.handle(req, response);
  return { response, calls };
}

test("01 disabled by default", async () => {
  const x = await run();
  assert.equal(x.response.code, 503);
  assert.equal(x.calls.length, 0);
});
test("02 missing ingress fails closed", async () => {
  const x = await run({ enabled: true, noIngress: true });
  assert.equal(x.response.code, 503);
  assert.equal(x.calls.length, 0);
});
test("03 missing trusted IP denied", async () => {
  const x = await run({ enabled: true, ip: null });
  assert.equal(x.response.code, 403);
  assert.equal(x.calls.length, 0);
});
test("04 valid trusted request reaches service", async () => {
  const x = await run({ enabled: true });
  assert.equal(x.response.code, 200);
  assert.equal(x.calls.length, 1);
  assert.equal(x.calls[0].trustedIp, "203.0.113.10");
  assert.equal(x.response.body.challengeId, challenge);
});
test("05 invalid Authorization rejected", async () => {
  const x = await run({ enabled: true,
    headers: { authorization: "Bearer invalid" } });
  assert.equal(x.response.code, 400);
  assert.equal(x.calls.length, 0);
});
test("06 oversized body rejected", async () => {
  const x = await run({ enabled: true, raw: "a".repeat(1100) });
  assert.equal(x.response.code, 413);
  assert.equal(x.calls.length, 0);
});
test("07 GET rejected", async () => {
  const x = await run({ enabled: true, method: "GET" });
  assert.equal(x.response.code, 405);
  assert.equal(x.calls.length, 0);
});
test("08 query parameters rejected", async () => {
  const x = await run({ enabled: true,
    url: "/registration/otp/send?x=1" });
  assert.equal(x.response.code, 400);
  assert.equal(x.calls.length, 0);
});
test("09 untrusted forwarded headers are ignored", async () => {
  const x = await run({ enabled: true,
    headers: { "x-forwarded-for": "8.8.8.8",
               "x-real-ip": "9.9.9.9" } });
  assert.equal(x.response.code, 200);
  assert.equal(x.calls[0].trustedIp, "203.0.113.10");
});
