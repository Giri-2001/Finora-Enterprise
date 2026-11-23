"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");

const {
  createUsernamePeerIdentity,
  normalizeSocketIp
} = require("./registrationUsernamePeerIdentity");

function identity(secret = Buffer.alloc(32, 11)) {
  return createUsernamePeerIdentity({ secret });
}

function request(ip, headers = {}) {
  return {
    socket: { remoteAddress: ip },
    headers
  };
}

test("01 strong HMAC secret required", () => {
  assert.throws(
    () => createUsernamePeerIdentity({}),
    /HMAC_SECRET_REQUIRED/
  );
  assert.throws(
    () => createUsernamePeerIdentity({
      secret: Buffer.alloc(16)
    }),
    /HMAC_SECRET_REQUIRED/
  );
});

test("02 valid IPv4 produces 32-byte digest", () => {
  const result = identity().fromDirectSocket(
    request("192.0.2.10")
  );

  assert.ok(Buffer.isBuffer(result));
  assert.equal(result.length, 32);
});

test("03 same peer produces stable digest", () => {
  const key = identity();
  const first = key.fromDirectSocket(
    request("192.0.2.10")
  );
  const second = key.fromDirectSocket(
    request("192.0.2.10")
  );

  assert.ok(first.equals(second));
});

test("04 different peers produce different digests", () => {
  const key = identity();

  const a = key.fromDirectSocket(request("192.0.2.10"));
  const b = key.fromDirectSocket(request("192.0.2.11"));

  assert.equal(a.equals(b), false);
});

test("05 different secrets produce different digests", () => {
  const a = identity(Buffer.alloc(32, 1))
    .fromDirectSocket(request("192.0.2.10"));

  const b = identity(Buffer.alloc(32, 2))
    .fromDirectSocket(request("192.0.2.10"));

  assert.equal(a.equals(b), false);
});

test("06 spoofed forwarded headers ignored", () => {
  const key = identity();

  const clean = key.fromDirectSocket(
    request("192.0.2.10")
  );

  const spoofed = key.fromDirectSocket(
    request("192.0.2.10", {
      "x-forwarded-for": "203.0.113.99",
      "x-real-ip": "198.51.100.55",
      "forwarded": "for=203.0.113.88"
    })
  );

  assert.ok(clean.equals(spoofed));
});

test("07 IPv4-mapped IPv6 equals IPv4", () => {
  const key = identity();

  const a = key.fromDirectSocket(
    request("192.0.2.10")
  );

  const b = key.fromDirectSocket(
    request("::ffff:192.0.2.10")
  );

  assert.ok(a.equals(b));
});

test("08 canonical IPv6 identity stable", () => {
  const key = identity();

  const a = key.fromDirectSocket(
    request("2001:0db8:0:0:0:0:0:1")
  );

  const b = key.fromDirectSocket(
    request("2001:db8::1")
  );

  assert.ok(a.equals(b));
});

test("09 missing socket address fails closed", () => {
  const key = identity();

  assert.equal(
    key.fromDirectSocket({ socket: {} }),
    null
  );

  assert.equal(key.fromDirectSocket({}), null);
  assert.equal(key.fromDirectSocket(null), null);
});

test("10 malformed IP fails closed", () => {
  const key = identity();

  for (const ip of [
    "not-an-ip",
    "192.0.2.999",
    "192.0.2.10, 203.0.113.1",
    " 192.0.2.10",
    "fe80::1%eth0"
  ]) {
    assert.equal(
      key.fromDirectSocket(request(ip)),
      null
    );
  }
});

test("11 raw IP not returned", () => {
  const result = identity().fromDirectSocket(
    request("192.0.2.10")
  );

  assert.ok(Buffer.isBuffer(result));
  assert.equal(result.length, 32);
  assert.equal(
    result.toString("hex").includes("192.0.2.10"),
    false
  );
});

test("12 caller cannot mutate secret after creation", () => {
  const source = randomBytes(32);
  const key = identity(source);

  const before = key.fromDirectSocket(
    request("192.0.2.10")
  );

  source.fill(0);

  const after = key.fromDirectSocket(
    request("192.0.2.10")
  );

  assert.ok(before.equals(after));
});

test("13 missing/weak secret types rejected", () => {
  for (const secret of [
    undefined,
    null,
    "12345678901234567890123456789012",
    new Uint8Array(32)
  ]) {
    assert.throws(
      () => createUsernamePeerIdentity({ secret }),
      /HMAC_SECRET_REQUIRED/
    );
  }
});

test("14 no forwarded-header fallback", () => {
  const key = identity();

  const result = key.fromDirectSocket({
    socket: {},
    headers: {
      "x-forwarded-for": "192.0.2.10"
    }
  });

  assert.equal(result, null);
});

test("15 localhost IPv4 and IPv6 accepted", () => {
  const key = identity();

  const ipv4 = key.fromDirectSocket(
    request("127.0.0.1")
  );

  const ipv6 = key.fromDirectSocket(
    request("::1")
  );

  assert.equal(ipv4.length, 32);
  assert.equal(ipv6.length, 32);
  assert.equal(ipv4.equals(ipv6), false);
});

test("16 no plain SHA256 of IP", () => {
  const { createHash } = require("node:crypto");

  const ip = "192.0.2.10";

  const plain = createHash("sha256")
    .update(ip)
    .digest();

  const signed = identity().fromDirectSocket(
    request(ip)
  );

  assert.equal(plain.equals(signed), false);
});