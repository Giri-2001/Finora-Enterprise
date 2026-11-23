"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createHmac
} = require("node:crypto");

const {
  createUsernameSignedIngressVerifier
} = require("./registrationUsernameSignedIngress");

const ROUTE = "/registration/username-availability";
const INGRESS = Buffer.alloc(32, 31);
const PEER = Buffer.alloc(32, 47);

function verifier(ingressSecret = INGRESS) {
  return createUsernameSignedIngressVerifier({
    ingressSecret,
    peerSecret: PEER,
    route: ROUTE
  });
}

function makeRequest({
  ip = "192.0.2.10",
  method = "GET",
  path = ROUTE,
  time = String(Math.floor(Date.now() / 1000)),
  secret = INGRESS,
  signMethod = method,
  signPath = path
} = {}) {
  const payload = JSON.stringify([
    "PAISARULE_INGRESS_ASSERTION_V1",
    signMethod,
    signPath,
    ip,
    time
  ]);

  const signature = createHmac(
    "sha256",
    secret
  ).update(payload).digest("hex");

  const headers = {
    "x-paisarule-ingress-ip": ip,
    "x-paisarule-ingress-time": time,
    "x-paisarule-ingress-signature": signature
  };

  const rawHeaders = Object.entries(headers)
    .flatMap(([name, value]) => [name, value]);

  return {
    method,
    url: path,
    headers,
    rawHeaders,
    socket: { remoteAddress: "10.0.0.5" }
  };
}

test("01 valid assertion returns 32-byte digest", () => {
  const result = verifier().resolve(makeRequest());
  assert.ok(Buffer.isBuffer(result));
  assert.equal(result.length, 32);
});

test("02 stable peer identity", () => {
  const subject = verifier();
  const a = subject.resolve(makeRequest());
  const b = subject.resolve(makeRequest());
  assert.ok(a.equals(b));
});

test("03 unsigned request rejected", () => {
  assert.equal(
    verifier().resolve({
      method: "GET",
      url: ROUTE,
      headers: {},
      socket: { remoteAddress: "10.0.0.5" }
    }),
    null
  );
});

test("04 incorrect ingress secret rejected", () => {
  assert.equal(
    verifier().resolve(
      makeRequest({
        secret: Buffer.alloc(32, 99)
      })
    ),
    null
  );
});

test("05 expired assertion rejected", () => {
  assert.equal(
    verifier().resolve(
      makeRequest({
        time: String(
          Math.floor(Date.now() / 1000) - 120
        )
      })
    ),
    null
  );
});

test("06 future assertion rejected", () => {
  assert.equal(
    verifier().resolve(
      makeRequest({
        time: String(
          Math.floor(Date.now() / 1000) + 120
        )
      })
    ),
    null
  );
});

test("07 changed IP rejected", () => {
  const req = makeRequest();
  req.headers["x-paisarule-ingress-ip"] =
    "192.0.2.99";

  assert.equal(verifier().resolve(req), null);
});

test("08 different request path rejected", () => {
  const req = makeRequest();
  req.url = "/another/path";
  assert.equal(verifier().resolve(req), null);
});

test("09 POST request rejected", () => {
  const req = makeRequest();
  req.method = "POST";
  assert.equal(verifier().resolve(req), null);
});

test("10 duplicate signed header rejected", () => {
  const req = makeRequest();

  req.rawHeaders.push(
    "X-Paisarule-Ingress-IP",
    "192.0.2.99"
  );

  assert.equal(verifier().resolve(req), null);
});

test("11 forwarded headers cannot override identity", () => {
  const subject = verifier();
  const clean = makeRequest();
  const forged = makeRequest();

  forged.headers["x-forwarded-for"] =
    "203.0.113.99";

  forged.headers["x-real-ip"] =
    "203.0.113.88";

  assert.ok(
    subject.resolve(clean).equals(
      subject.resolve(forged)
    )
  );
});

test("12 direct socket IP cannot substitute signature", () => {
  const req = makeRequest();

  delete req.headers[
    "x-paisarule-ingress-signature"
  ];

  assert.equal(verifier().resolve(req), null);
});

test("13 weak or reused keys rejected", () => {
  assert.throws(
    () => createUsernameSignedIngressVerifier({
      ingressSecret: Buffer.alloc(8),
      peerSecret: PEER,
      route: ROUTE
    }),
    /STRONG_SECRETS_REQUIRED/
  );

  assert.throws(
    () => createUsernameSignedIngressVerifier({
      ingressSecret: PEER,
      peerSecret: PEER,
      route: ROUTE
    }),
    /SEPARATE_KEYS_REQUIRED/
  );
});

test("14 invalid route configuration rejected", () => {
  assert.throws(
    () => createUsernameSignedIngressVerifier({
      ingressSecret: INGRESS,
      peerSecret: PEER,
      route: ""
    }),
    /EXPLICIT_ROUTE_REQUIRED/
  );
});