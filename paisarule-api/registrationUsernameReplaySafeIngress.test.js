"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createHmac, randomBytes } = require("node:crypto");

const {
  createReplaySafeUsernameIngress
} = require("./registrationUsernameReplaySafeIngress");

const ROUTE = "/registration/username-availability";
const INGRESS = Buffer.alloc(32, 21);
const PEER = Buffer.alloc(32, 42);

function store() {
  const consumed = new Set();

  return {
    async consumeOnce(key, ttl) {
      assert.equal(ttl, 90);
      if (consumed.has(key)) return false;
      consumed.add(key);
      return true;
    }
  };
}

function verifier(nonceStore = store()) {
  return createReplaySafeUsernameIngress({
    ingressSecret: INGRESS,
    peerSecret: PEER,
    nonceStore
  });
}

function signedRequest(options = {}) {
  const ip = options.ip || "192.0.2.10";
  const url = options.url || ROUTE + "?username=testuser";
  const time = options.time ||
    String(Math.floor(Date.now() / 1000));
  const nonce = options.nonce ||
    randomBytes(16).toString("hex");

  const payload = JSON.stringify([
    "PAISARULE_USERNAME_INGRESS_V2",
    "GET", url, ip, time, nonce
  ]);

  const signature = createHmac(
    "sha256", options.secret || INGRESS
  ).update(payload).digest("hex");

  const headers = {
    "x-paisarule-ingress-ip": ip,
    "x-paisarule-ingress-time": time,
    "x-paisarule-ingress-nonce": nonce,
    "x-paisarule-ingress-signature": signature
  };

  return {
    method: "GET",
    url,
    headers,
    rawHeaders: Object.entries(headers).flatMap(
      ([name, value]) => [name, value]
    ),
    socket: { remoteAddress: "10.0.0.5" }
  };
}

test("01 valid signed request accepted", async () => {
  const result = await verifier().resolve(signedRequest());
  assert.ok(Buffer.isBuffer(result));
  assert.equal(result.length, 32);
});

test("02 same assertion replay rejected", async () => {
  const v = verifier();
  const req = signedRequest();

  assert.ok(await v.resolve(req));
  assert.equal(await v.resolve(req), null);
});

test("03 concurrent replay only one accepted", async () => {
  const v = verifier();
  const req = signedRequest();

  const results = await Promise.all(
    Array.from({ length: 20 }, () => v.resolve(req))
  );

  assert.equal(
    results.filter(Buffer.isBuffer).length, 1
  );
  assert.equal(
    results.filter(value => value === null).length, 19
  );
});

test("04 two verifier instances share nonce authority", async () => {
  const shared = store();
  const a = verifier(shared);
  const b = verifier(shared);
  const req = signedRequest();

  assert.ok(await a.resolve(req));
  assert.equal(await b.resolve(req), null);
});

test("05 distinct nonces accepted for same peer", async () => {
  const v = verifier();
  const a = await v.resolve(signedRequest());
  const b = await v.resolve(signedRequest());

  assert.ok(a.equals(b));
});

test("06 forged signature rejected", async () => {
  const req = signedRequest();
  req.headers["x-paisarule-ingress-signature"] =
    "0".repeat(64);

  assert.equal(await verifier().resolve(req), null);
});

test("07 expired timestamp rejected", async () => {
  const req = signedRequest({
    time: String(Math.floor(Date.now() / 1000) - 120)
  });

  assert.equal(await verifier().resolve(req), null);
});

test("08 missing nonce rejected", async () => {
  const req = signedRequest();
  delete req.headers["x-paisarule-ingress-nonce"];

  assert.equal(await verifier().resolve(req), null);
});

test("09 duplicate nonce header rejected", async () => {
  const req = signedRequest();
  req.rawHeaders.push(
    "X-Paisarule-Ingress-Nonce",
    req.headers["x-paisarule-ingress-nonce"]
  );

  assert.equal(await verifier().resolve(req), null);
});

test("10 tampered query rejected", async () => {
  const req = signedRequest();
  req.url = ROUTE + "?username=another";

  assert.equal(await verifier().resolve(req), null);
});

test("11 nonce store failure fails closed", async () => {
  const v = verifier({
    async consumeOnce() {
      throw new Error("DB_UNAVAILABLE");
    }
  });

  assert.equal(
    await v.resolve(signedRequest()), null
  );
});

test("12 unavailable nonce store fails closed", async () => {
  const v = verifier({
    async consumeOnce() {
      return undefined;
    }
  });

  assert.equal(
    await v.resolve(signedRequest()), null
  );
});

test("13 store required at initialization", () => {
  assert.throws(
    () => createReplaySafeUsernameIngress({
      ingressSecret: INGRESS,
      peerSecret: PEER
    }),
    /ATOMIC_NONCE_STORE_REQUIRED/
  );
});

test("14 distinct ingress and peer keys required", () => {
  assert.throws(
    () => createReplaySafeUsernameIngress({
      ingressSecret: PEER,
      peerSecret: PEER,
      nonceStore: store()
    }),
    /SEPARATE_KEYS_REQUIRED/
  );
});

test("15 direct socket alone cannot authenticate", async () => {
  const v = verifier();

  assert.equal(
    await v.resolve({
      method: "GET",
      url: ROUTE,
      headers: {},
      rawHeaders: [],
      socket: { remoteAddress: "192.0.2.10" }
    }),
    null
  );
});

test("16 wrong path rejected", async () => {
  const req = signedRequest();
  req.url = "/registration/another-route";

  assert.equal(await verifier().resolve(req), null);
});