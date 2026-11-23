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

function createReplaySafeUsernameIngress(options) {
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

  // This must be an atomic shared operation, such as
  // PostgreSQL INSERT ... ON CONFLICT DO NOTHING.
  // In-memory storage is not production-safe.
  if (!options.nonceStore ||
      typeof options.nonceStore.consumeOnce !== "function") {
    throw new TypeError("ATOMIC_NONCE_STORE_REQUIRED");
  }

  const secret = Buffer.from(options.ingressSecret);
  const peer = createUsernamePeerIdentity({
    secret: options.peerSecret
  });

  const nonceStore = options.nonceStore;

  async function resolve(req) {
    try {
      if (!req || req.method !== "GET" ||
          typeof req.url !== "string" ||
          req.url.length > 4096 ||
          req.url.split("?")[0] !== ROUTE) {
        return null;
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
        return null;
      }

      const normalized = normalizeSocketIp(ip);

      if (!normalized || normalized !== ip) {
        return null;
      }

      const timestamp = Number(time);
      const now = Math.floor(Date.now() / 1000);

      if (!Number.isSafeInteger(timestamp) ||
          Math.abs(now - timestamp) > 30) {
        return null;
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
        return null;
      }

      // HMAC-derived nonce key: no client IP or raw
      // assertion is sent to the shared nonce store.
      const nonceKey = createHmac("sha256", secret)
        .update("PAISARULE_NONCE_V2\0")
        .update(nonce.toLowerCase())
        .digest("hex");

      // 90s retention covers the +/-30s clock window.
      // Exactly true means committed first consumption.
      const consumed = await nonceStore.consumeOnce(
        nonceKey, 90
      );

      if (consumed !== true) {
        return null;
      }

      return peer.fromDirectSocket({
        socket: { remoteAddress: ip }
      });
    } catch (_) {
      // Database outage, malformed request or store
      // failure must never authorize a request.
      return null;
    }
  }

  return Object.freeze({ resolve });
}

module.exports = {
  createReplaySafeUsernameIngress
};