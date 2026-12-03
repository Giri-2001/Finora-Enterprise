"use strict";

const {
  createHmac,
  timingSafeEqual
} = require("node:crypto");

const {
  normalizeSocketIp,
  createUsernamePeerIdentity
} = require("./registrationUsernamePeerIdentity");

const DOMAIN = "PAISARULE_USERNAME_INGRESS_V2";
const ROUTE = "/registration/username-availability";

function header(req, name) {
  if (!req || !Array.isArray(req.rawHeaders) ||
      req.rawHeaders.length % 2 !== 0) {
    return null;
  }

  let count = 0;

  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    if (typeof req.rawHeaders[i] === "string" &&
        req.rawHeaders[i].toLowerCase() === name) {
      count++;
    }
  }

  if (count !== 1 || !req.headers) {
    return null;
  }

  const value = req.headers[name];

  return typeof value === "string" ? value : null;
}

function createUsernameAtomicSignedIngress(options) {
  if (!options ||
      !Buffer.isBuffer(options.ingressSecret) ||
      options.ingressSecret.length < 32 ||
      !Buffer.isBuffer(options.peerSecret) ||
      options.peerSecret.length < 32) {
    throw new TypeError("STRONG_SECRETS_REQUIRED");
  }

  if (options.ingressSecret.equals(options.peerSecret)) {
    throw new TypeError("SEPARATE_KEYS_REQUIRED");
  }

  // Only a trusted atomic admission service is accepted.
  if (!options.admission ||
      typeof options.admission.admit !== "function") {
    throw new TypeError("ATOMIC_ADMISSION_REQUIRED");
  }

  const secret = Buffer.from(options.ingressSecret);
  const peer = createUsernamePeerIdentity({
    secret: options.peerSecret
  });

  const admission = options.admission;

  function denied() {

    return Object.freeze({
      allowed: false,
      reason: "USERNAME_INGRESS_DENIED",
      retryAfterSeconds: 0
    });
  }

  function unavailable() {

    return Object.freeze({
      allowed: false,
      reason: "SHARED_ADMISSION_UNAVAILABLE",
      retryAfterSeconds: 0
    });
  }

  async function resolve(req) {
    try {
      if (!req || req.method !== "GET" ||
          typeof req.url !== "string" ||
          req.url.length > 4096 ||
          req.url.split("?")[0] !== ROUTE) {
        return denied();
      }

      const ip = header(req, "x-paisarule-ingress-ip");
      const time = header(req, "x-paisarule-ingress-time");
      const nonce = header(req, "x-paisarule-ingress-nonce");
      const signature = header(
        req, "x-paisarule-ingress-signature"
      );

      if (!ip || !time || !nonce || !signature ||
          !/^[0-9]{10}$/.test(time) ||
          !/^[a-f0-9]{32}$/i.test(nonce) ||
          !/^[a-f0-9]{64}$/i.test(signature)) {
        return denied();
      }

      const normalized = normalizeSocketIp(ip);

      if (!normalized || normalized !== ip) {
        return denied();
      }

      const timestamp = Number(time);
      const now = Math.floor(Date.now() / 1000);

      if (!Number.isSafeInteger(timestamp) ||
          Math.abs(now - timestamp) > 30) {
        return denied();
      }

      // Bind the full request target, including query.
      const payload = JSON.stringify([
        DOMAIN, "GET", req.url, ip, time,
        nonce.toLowerCase()
      ]);

      const expected = createHmac("sha256", secret)
        .update(payload, "utf8")
        .digest();

      const supplied = Buffer.from(signature, "hex");

      if (supplied.length !== expected.length ||
          !timingSafeEqual(supplied, expected)) {
        return denied();
      }

      // HMAC-derived nonce key: no client IP or raw
      // assertion is sent to the shared nonce store.
      const nonceKey = createHmac("sha256", secret)
        .update("PAISARULE_NONCE_V2\0")
        .update(nonce.toLowerCase())
        .digest("hex");

      // PAISARULE_R481_G4_ATOMIC_ADMISSION

      const peerDigest = peer.fromDirectSocket({
        socket: { remoteAddress: ip }
      });

      if (
        !Buffer.isBuffer(peerDigest) ||
        peerDigest.length !== 32
      ) {
        return denied();
      }

      // This is the only database admission call.
      // The atomic repository checks DB-clock freshness,
      // replay protection and both quotas in one transaction.

      let result;

      try {

        result = await admission.admit({
          peerDigest: Buffer.from(peerDigest),
          nonceKey,
          signedTimestamp: timestamp
        });

      } catch (_) {

        return unavailable();
      }

      if (
        result?.allowed === true &&
        result.reason === null &&
        result.retryAfterSeconds === 0
      ) {

        return Object.freeze({
          allowed: true,
          reason: null,
          retryAfterSeconds: 0
        });
      }

      if (
        result?.allowed === false &&
        result.reason === "RATE_LIMITED" &&
        result.retryAfterSeconds === 60
      ) {

        return Object.freeze({
          allowed: false,
          reason: "RATE_LIMITED",
          retryAfterSeconds: 60
        });
      }

      if (
        result?.allowed === false &&
        result.reason === "USERNAME_INGRESS_DENIED" &&
        result.retryAfterSeconds === 0
      ) {
        return denied();
      }

      return unavailable();

      // END PAISARULE_R481_G4_ATOMIC_ADMISSION
    } catch (_) {
      // Database outage, malformed request or store
      // failure must never authorize a request.
      return denied();
    }
  }

  return Object.freeze({ resolve });
}

module.exports = Object.freeze({
  createUsernameAtomicSignedIngress
});