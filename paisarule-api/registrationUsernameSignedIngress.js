"use strict";

const {
  createHmac,
  timingSafeEqual
} = require("node:crypto");

const {
  normalizeSocketIp,
  createUsernamePeerIdentity
} = require("./registrationUsernamePeerIdentity");

const DOMAIN = "PAISARULE_INGRESS_ASSERTION_V1";

const IP_HEADER = "x-paisarule-ingress-ip";
const TIME_HEADER = "x-paisarule-ingress-time";
const SIGN_HEADER = "x-paisarule-ingress-signature";

function signedPayload(method, path, ip, timestamp) {
  return JSON.stringify([
    DOMAIN,
    method,
    path,
    ip,
    timestamp
  ]);
}

function createUsernameSignedIngressVerifier(options) {
  if (
    !options ||
    !Buffer.isBuffer(options.ingressSecret) ||
    options.ingressSecret.length < 32 ||
    !Buffer.isBuffer(options.peerSecret) ||
    options.peerSecret.length < 32
  ) {
    throw new TypeError("STRONG_SECRETS_REQUIRED");
  }

  if (options.ingressSecret.equals(options.peerSecret)) {
    throw new TypeError("SEPARATE_KEYS_REQUIRED");
  }

  if (
    typeof options.route !== "string" ||
    !/^\/[a-zA-Z0-9/_-]+$/.test(options.route)
  ) {
    throw new TypeError("EXPLICIT_ROUTE_REQUIRED");
  }

  const ingressSecret = Buffer.from(options.ingressSecret);

  const peerIdentity = createUsernamePeerIdentity({
    secret: options.peerSecret
  });

  const route = options.route;

  function readHeader(req, name) {
    const raw = req && req.rawHeaders;

    if (Array.isArray(raw)) {
      if (raw.length % 2 !== 0) {
        return null;
      }

      let count = 0;

      for (let i = 0; i < raw.length; i += 2) {
        if (
          typeof raw[i] === "string" &&
          raw[i].toLowerCase() === name
        ) {
          count++;
        }
      }

      if (count !== 1) {
        return null;
      }
    }

    const headers = req && req.headers;

    if (!headers || typeof headers !== "object") {
      return null;
    }

    const value = headers[name];

    return typeof value === "string" ? value : null;
  }

  function resolve(req) {
    if (
      !req ||
      req.method !== "GET" ||
      typeof req.url !== "string"
    ) {
      return null;
    }

    const path = req.url.split("?")[0];

    if (path !== route) {
      return null;
    }

    const rawIp = readHeader(req, IP_HEADER);
    const rawTime = readHeader(req, TIME_HEADER);
    const rawSignature = readHeader(req, SIGN_HEADER);

    if (
      !rawIp ||
      !rawTime ||
      !rawSignature ||
      !/^[0-9]{10,11}$/.test(rawTime) ||
      !/^[a-f0-9]{64}$/i.test(rawSignature)
    ) {
      return null;
    }

    const ip = normalizeSocketIp(rawIp);

    if (!ip || ip !== rawIp) {
      return null;
    }

    const timestamp = Number(rawTime);
    const now = Math.floor(Date.now() / 1000);

    if (
      !Number.isSafeInteger(timestamp) ||
      Math.abs(now - timestamp) > 30
    ) {
      return null;
    }

    const expected = createHmac("sha256", ingressSecret)
      .update(
        signedPayload(
          "GET",
          route,
          ip,
          rawTime
        ),
        "utf8"
      )
      .digest();

    const supplied = Buffer.from(
      rawSignature,
      "hex"
    );

    if (
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    ) {
      return null;
    }

    // Only after successful authentication,
    // derive the existing peer HMAC identity.
    // Never return or persist the raw IP.
    return peerIdentity.fromDirectSocket({
      socket: {
        remoteAddress: ip
      }
    });
  }

  return Object.freeze({ resolve });
}

module.exports = {
  createUsernameSignedIngressVerifier
};