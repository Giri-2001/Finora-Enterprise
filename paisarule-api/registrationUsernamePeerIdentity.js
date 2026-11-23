"use strict";

const { createHmac } = require("node:crypto");
const { isIP } = require("node:net");

const DOMAIN = "PAISARULE_USERNAME_PEER_V1";

function normalizeSocketIp(input) {
  if (
    typeof input !== "string" ||
    input.length === 0 ||
    input.length > 64 ||
    input !== input.trim() ||
    input.includes("%")
  ) {
    return null;
  }

  // IPv4-mapped IPv6 and plain IPv4 identify
  // the same direct socket peer.
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(input);

  if (mapped) {
    if (isIP(mapped[1]) !== 4) {
      return null;
    }

    return mapped[1];
  }

  const version = isIP(input);

  if (version === 4) {
    return input;
  }

  if (version !== 6) {
    return null;
  }

  // URL parsing canonicalizes IPv6 text representations.
  // This is NOT a proxy or forwarded-header parser.
  try {
    const hostname = new URL(
      "http://[" + input + "]/"
    ).hostname;

    if (
      !hostname.startsWith("[") ||
      !hostname.endsWith("]")
    ) {
      return null;
    }

    return hostname.slice(1, -1).toLowerCase();
  } catch (_) {
    return null;
  }
}

function createUsernamePeerIdentity(options) {
  if (
    !options ||
    !Buffer.isBuffer(options.secret) ||
    options.secret.length < 32
  ) {
    throw new TypeError("HMAC_SECRET_REQUIRED");
  }

  // Copy to prevent callers from modifying the key buffer
  // after this module is initialized.
  const secret = Buffer.from(options.secret);

  function fromDirectSocket(request) {
    const socketIp = request &&
      request.socket &&
      request.socket.remoteAddress;

    const normalized = normalizeSocketIp(socketIp);

    if (!normalized) {
      return null;
    }

    // Never read X-Forwarded-For, Forwarded or X-Real-IP.
    // A separate validated trusted-proxy adapter is required
    // for production requests arriving via reverse proxies.
    return createHmac("sha256", secret)
      .update(DOMAIN, "utf8")
      .update(Buffer.from([0]))
      .update(normalized, "utf8")
      .digest();
  }

  return Object.freeze({
    fromDirectSocket
  });
}

module.exports = {
  createUsernamePeerIdentity,
  normalizeSocketIp
};