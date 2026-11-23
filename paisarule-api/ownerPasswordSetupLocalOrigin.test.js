"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  LOCAL_ORIGINS,
  isAllowedOwnerSetupLocalOrigin: allowed,
  ownerSetupLocalCorsHeaders: cors
} = require("./ownerPasswordSetupLocalOrigin");

// IMPORTANT:
// An explicitly supplied undefined Origin must stay undefined.
// Do NOT use destructuring defaults for this property.
function makeRequest(options = {}) {
  const origin = Object.prototype.hasOwnProperty.call(
    options, "origin"
  )
    ? options.origin
    : "http://localhost:5173";

  return {
    socket: {
      remoteAddress: options.peer || "127.0.0.1"
    },
    headers: {
      origin,
      host: options.host || "127.0.0.1:55439",
      "x-forwarded-for": "127.0.0.1"
    }
  };
}

test("01 localhost frontend allowed", () => {
  assert.equal(allowed(makeRequest()), true);
});

test("02 numeric localhost allowed", () => {
  assert.equal(allowed(makeRequest({
    origin: "http://127.0.0.1:5173"
  })), true);
});

test("03 IPv6 loopback allowed", () => {
  assert.equal(allowed(makeRequest({
    peer: "::1"
  })), true);
});

test("04 mapped IPv4 loopback allowed", () => {
  assert.equal(allowed(makeRequest({
    peer: "::ffff:127.0.0.1"
  })), true);
});

test("05 external website denied", () => {
  assert.equal(allowed(makeRequest({
    origin: "https://example.com"
  })), false);
});

test("06 unexpected frontend port denied", () => {
  assert.equal(allowed(makeRequest({
    origin: "http://localhost:5174"
  })), false);
});

test("07 deceptive and missing origins denied", () => {
  const deniedOrigins = [
    "http://localhost:5173.attacker.test",
    "http://localhost:5173/",
    "http://localhost:5173/other",
    "http://localhost:5173@attacker.test",
    "null",
    "",
    undefined,
    null
  ];

  for (const origin of deniedOrigins) {
    assert.equal(
      allowed(makeRequest({ origin })),
      false,
      "Unexpectedly accepted Origin: " + String(origin)
    );
  }
});

test("08 remote peer denied despite forwarded header", () => {
  assert.equal(allowed(makeRequest({
    peer: "192.168.1.50"
  })), false);
});

test("09 incorrect API Host denied", () => {
  for (const host of [
    "localhost:55439",
    "127.0.0.1:55440",
    "127.0.0.1:4100",
    "paisarule.com"
  ]) {
    assert.equal(allowed(makeRequest({ host })), false);
  }
});

test("10 invalid request denied", () => {
  assert.equal(allowed(null), false);
  assert.equal(allowed({}), false);
});

test("11 allowed CORS headers are exact", () => {
  const headers = cors(makeRequest());

  assert.equal(
    headers["Access-Control-Allow-Origin"],
    "http://localhost:5173"
  );
  assert.equal(
    headers["Access-Control-Allow-Methods"],
    "POST, OPTIONS"
  );
  assert.equal(
    headers["Access-Control-Allow-Headers"],
    "content-type"
  );
  assert.equal(headers["Vary"], "Origin");
  assert.equal(headers["Cache-Control"], "no-store");
});

test("12 denied origin receives no CORS headers", () => {
  assert.equal(cors(makeRequest({
    origin: "https://attacker.test"
  })), null);

  assert.equal(cors(makeRequest({
    origin: undefined
  })), null);
});

test("13 only two exact origins configured", () => {
  assert.deepEqual([...LOCAL_ORIGINS], [
    "http://localhost:5173",
    "http://127.0.0.1:5173"
  ]);
});

test("14 missing Origin property is denied", () => {
  const req = makeRequest();
  delete req.headers.origin;

  assert.equal(allowed(req), false);
  assert.equal(cors(req), null);
});