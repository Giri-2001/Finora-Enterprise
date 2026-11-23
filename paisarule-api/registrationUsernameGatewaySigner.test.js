"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");

const {
  createUsernameGatewaySigner
} = require("./registrationUsernameGatewaySigner");

const {
  createReplaySafeUsernameIngress
} = require("./registrationUsernameReplaySafeIngress");

const ROUTE = "/registration/username-availability";
const ingressSecret = Buffer.alloc(32, 27);
const peerSecret = Buffer.alloc(32, 59);

function signer(secret = ingressSecret) {
  return createUsernameGatewaySigner({
    ingressSecret: secret
  });
}

function signedRequest(
  ip = "192.0.2.10",
  target = ROUTE + "?username=partner"
) {
  const headers = signer().sign({
    method: "GET",
    verifiedClientIp: ip,
    requestTarget: target
  });

  return {
    method: "GET",
    url: target,
    headers,
    rawHeaders: Object.entries(headers).flatMap(
      ([key, value]) => [key, value]
    ),
    socket: {
      remoteAddress: "10.0.0.5"
    }
  };
}

function sharedStore() {
  const seen = new Set();

  return {
    async consumeOnce(key, ttl) {
      assert.equal(ttl, 90);

      if (seen.has(key)) {
        return false;
      }

      seen.add(key);
      return true;
    }
  };
}

function verifier(nonceStore = sharedStore()) {
  return createReplaySafeUsernameIngress({
    ingressSecret,
    peerSecret,
    nonceStore
  });
}

test("01 strong ingress secret required", () => {
  assert.throws(
    () => createUsernameGatewaySigner({}),
    /STRONG_INGRESS_SECRET_REQUIRED/
  );

  assert.throws(
    () => signer(Buffer.alloc(8)),
    /STRONG_INGRESS_SECRET_REQUIRED/
  );
});

test("02 gateway produces four signed headers", () => {
  const headers = signer().sign({
    method: "GET",
    verifiedClientIp: "192.0.2.10",
    requestTarget: ROUTE
  });

  assert.equal(Object.keys(headers).length, 4);
  assert.match(headers["x-paisarule-ingress-nonce"], /^[a-f0-9]{32}$/);
  assert.match(headers["x-paisarule-ingress-signature"], /^[a-f0-9]{64}$/);
  assert.equal(headers["x-paisarule-ingress-ip"], "192.0.2.10");
});

test("03 signer output accepted by real V2 verifier", async () => {
  const value = await verifier().resolve(signedRequest());

  assert.ok(Buffer.isBuffer(value));
  assert.equal(value.length, 32);
});

test("04 signed request replay rejected", async () => {
  const verify = verifier();
  const req = signedRequest();

  assert.ok(await verify.resolve(req));
  assert.equal(await verify.resolve(req), null);
});

test("05 each signature has unique nonce", () => {
  const make = () => signer().sign({
    method: "GET",
    verifiedClientIp: "192.0.2.10",
    requestTarget: ROUTE
  });

  const first = make();
  const second = make();

  assert.notEqual(
    first["x-paisarule-ingress-nonce"],
    second["x-paisarule-ingress-nonce"]
  );
});

test("06 same peer new nonce has same identity", async () => {
  const verify = verifier();

  const first = await verify.resolve(signedRequest());
  const second = await verify.resolve(signedRequest());

  assert.ok(first.equals(second));
});

test("07 different peers get different identity", async () => {
  const verify = verifier();

  const first = await verify.resolve(
    signedRequest("192.0.2.10")
  );

  const second = await verify.resolve(
    signedRequest("192.0.2.11")
  );

  assert.equal(first.equals(second), false);
});

test("08 malformed client IP rejected", () => {
  assert.throws(
    () => signer().sign({
      method: "GET",
      verifiedClientIp: "not-an-ip",
      requestTarget: ROUTE
    }),
    /VERIFIED_IP_REQUIRED/
  );
});

test("09 IPv4-mapped IPv6 normalized", async () => {
  const req = signedRequest("::ffff:192.0.2.10");

  assert.equal(
    req.headers["x-paisarule-ingress-ip"],
    "192.0.2.10"
  );

  assert.ok(await verifier().resolve(req));
});

test("10 only exact Username API route permitted", () => {
  for (const target of [
    "/username/check",
    "/registration/username-availability-extra",
    "/registration/other",
    "https://example.com/registration/username-availability",
    ROUTE + "#fragment",
    ROUTE + "\r\nx-injected: value"
  ]) {
    assert.throws(
      () => signer().sign({
        method: "GET",
        verifiedClientIp: "192.0.2.10",
        requestTarget: target
      }),
      /EXACT_ROUTE_REQUIRED/
    );
  }
});

test("11 POST method rejected", () => {
  assert.throws(
    () => signer().sign({
      method: "POST",
      verifiedClientIp: "192.0.2.10",
      requestTarget: ROUTE
    }),
    /GET_ONLY/
  );
});

test("12 modifying signed URL invalidates signature", async () => {
  const req = signedRequest();
  req.url = ROUTE + "?username=changed";

  assert.equal(await verifier().resolve(req), null);
});

test("13 modifying signed IP invalidates signature", async () => {
  const req = signedRequest();

  const modifiedHeaders = {
    ...req.headers,
    "x-paisarule-ingress-ip": "192.0.2.99"
  };

  req.headers = modifiedHeaders;
  req.rawHeaders = Object.entries(modifiedHeaders)
    .flatMap(([key, value]) => [key, value]);

  assert.equal(await verifier().resolve(req), null);
});

test("14 untrusted forwarded header cannot change identity", async () => {
  const req = signedRequest();

  const original = await verifier().resolve(req);

  const spoofed = signedRequest();

  spoofed.headers = {
    ...spoofed.headers,
    "x-forwarded-for": "203.0.113.99",
    "x-real-ip": "203.0.113.88"
  };

  const second = await verifier().resolve(spoofed);

  assert.ok(original.equals(second));
});

test("15 signer snapshots secret", () => {
  const secret = randomBytes(32);
  const instance = signer(secret);

  const input = {
    method: "GET",
    verifiedClientIp: "192.0.2.10",
    requestTarget: ROUTE
  };

  assert.equal(typeof instance.sign(input), "object");

  secret.fill(0);

  const second = instance.sign(input);

  assert.match(
    second["x-paisarule-ingress-signature"],
    /^[a-f0-9]{64}$/
  );
  assert.equal(Object.isFrozen(second), true);
});

test("16 input headers cannot be used as trusted IP", () => {
  assert.throws(
    () => signer().sign({
      method: "GET",
      requestTarget: ROUTE,
      headers: {
        "x-forwarded-for": "192.0.2.10",
        "x-real-ip": "192.0.2.10",
        "x-paisarule-ingress-ip": "192.0.2.10"
      }
    }),
    /VERIFIED_IP_REQUIRED/
  );
});