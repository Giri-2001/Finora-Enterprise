"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createUsernameClientIdentityGate,
  DIRECT_VERIFIED,
  PROXIED_UNVERIFIED
} = require("./registrationUsernameClientIdentityGate");

const SECRET = Buffer.alloc(32, 17);

function gate(mode, secret = SECRET) {
  return createUsernameClientIdentityGate({
    mode,
    secret
  });
}

function request(ip, headers = {}) {
  return {
    socket: { remoteAddress: ip },
    headers
  };
}

test("01 explicit network mode required", () => {
  assert.throws(
    () => createUsernameClientIdentityGate({
      secret: SECRET
    }),
    /EXPLICIT_NETWORK_MODE_REQUIRED/
  );
});

test("02 unknown mode rejected", () => {
  for (const mode of [
    "",
    "auto",
    "railway",
    "DIRECT",
    "TRUST_ALL",
    null
  ]) {
    assert.throws(
      () => gate(mode),
      /EXPLICIT_NETWORK_MODE_REQUIRED/
    );
  }
});

test("03 strong HMAC secret required", () => {
  assert.throws(
    () => gate(DIRECT_VERIFIED, Buffer.alloc(8)),
    /HMAC_SECRET_REQUIRED/
  );

  assert.throws(
    () => gate(PROXIED_UNVERIFIED, null),
    /HMAC_SECRET_REQUIRED/
  );
});

test("04 verified direct socket has HMAC digest", () => {
  const result = gate(DIRECT_VERIFIED).resolve(
    request("192.0.2.10")
  );

  assert.ok(Buffer.isBuffer(result));
  assert.equal(result.length, 32);
});

test("05 direct identity stable", () => {
  const subject = gate(DIRECT_VERIFIED);

  const a = subject.resolve(request("192.0.2.10"));
  const b = subject.resolve(request("192.0.2.10"));

  assert.ok(a.equals(b));
});

test("06 direct identity ignores spoofed headers", () => {
  const subject = gate(DIRECT_VERIFIED);

  const clean = subject.resolve(
    request("192.0.2.10")
  );

  const forged = subject.resolve(
    request("192.0.2.10", {
      "x-forwarded-for": "203.0.113.2",
      "x-real-ip": "203.0.113.3",
      "forwarded": "for=203.0.113.4"
    })
  );

  assert.ok(clean.equals(forged));
});

test("07 unverified proxy fails closed", () => {
  const subject = gate(PROXIED_UNVERIFIED);

  assert.equal(
    subject.resolve(request("10.0.0.4")),
    null
  );
});

test("08 forwarded headers never authorize proxy", () => {
  const subject = gate(PROXIED_UNVERIFIED);

  const result = subject.resolve(
    request("10.0.0.4", {
      "x-forwarded-for": "192.0.2.10",
      "x-real-ip": "192.0.2.11",
      "forwarded": "for=192.0.2.12"
    })
  );

  assert.equal(result, null);
});

test("09 public IP does not bypass proxy mode", () => {
  assert.equal(
    gate(PROXIED_UNVERIFIED).resolve(
      request("198.51.100.10")
    ),
    null
  );
});

test("10 proxy mode rejects missing request", () => {
  const subject = gate(PROXIED_UNVERIFIED);

  assert.equal(subject.resolve(null), null);
  assert.equal(subject.resolve({}), null);
});

test("11 direct mode rejects missing or invalid IP", () => {
  const subject = gate(DIRECT_VERIFIED);

  assert.equal(subject.resolve(null), null);
  assert.equal(subject.resolve({}), null);

  assert.equal(
    subject.resolve(request("not-an-ip")),
    null
  );
});

test("12 mode is immutable", () => {
  const subject = gate(PROXIED_UNVERIFIED);

  assert.equal(Object.isFrozen(subject), true);
  assert.equal(subject.mode, PROXIED_UNVERIFIED);

  assert.equal(
    Object.getOwnPropertyDescriptor(
      subject, "mode"
    ).writable,
    false
  );
});

test("13 secret change does not alter initialized key", () => {
  const originalSecret = Buffer.alloc(32, 29);
  const subject = gate(
    DIRECT_VERIFIED,
    originalSecret
  );

  const before = subject.resolve(
    request("192.0.2.10")
  );

  originalSecret.fill(0);

  const after = subject.resolve(
    request("192.0.2.10")
  );

  assert.ok(before.equals(after));
});

test("14 proxy mode cannot use direct fallback", () => {
  const direct = gate(DIRECT_VERIFIED);
  const proxy = gate(PROXIED_UNVERIFIED);

  const input = request("127.0.0.1");

  assert.equal(direct.resolve(input).length, 32);
  assert.equal(proxy.resolve(input), null);
});