"use strict";

const { createHmac, randomBytes } = require("node:crypto");

const {
  normalizeSocketIp
} = require("./registrationUsernamePeerIdentity");

const DOMAIN = "PAISARULE_USERNAME_INGRESS_V2";
const ROUTE = "/registration/username-availability";

function createUsernameGatewaySigner(options) {
  if (
    !options ||
    !Buffer.isBuffer(options.ingressSecret) ||
    options.ingressSecret.length < 32
  ) {
    throw new TypeError("STRONG_INGRESS_SECRET_REQUIRED");
  }

  const secret = Buffer.from(options.ingressSecret);

  // Important: verifiedClientIp must originate from
  // an independently authenticated ingress boundary.
  // This module does not determine proxy trust.
  function sign({ verifiedClientIp, requestTarget, method } = {}) {
    if (method !== "GET") {
      throw new TypeError("GET_ONLY");
    }

    if (
      typeof requestTarget !== "string" ||
      requestTarget.length === 0 ||
      requestTarget.length > 4096 ||
      requestTarget.includes("#") ||
      /[\u0000-\u001f\u007f]/.test(requestTarget) ||
      !(
        requestTarget === ROUTE ||
        requestTarget.startsWith(ROUTE + "?")
      )
    ) {
      throw new TypeError("EXACT_ROUTE_REQUIRED");
    }

    const ip = normalizeSocketIp(verifiedClientIp);

    if (!ip) {
      throw new TypeError("VERIFIED_IP_REQUIRED");
    }

    // Sign only canonical IP representation.
    // The V2 verifier rejects noncanonical IPs.
    const time = String(Math.floor(Date.now() / 1000));
    const nonce = randomBytes(16).toString("hex");

    const payload = JSON.stringify([
      DOMAIN,
      "GET",
      requestTarget,
      ip,
      time,
      nonce
    ]);

    const signature = createHmac("sha256", secret)
      .update(payload, "utf8")
      .digest("hex");

    // Caller must replace, never append to,
    // incoming client-supplied assertion headers.
    const headers = Object.freeze({
      "x-paisarule-ingress-ip": ip,
      "x-paisarule-ingress-time": time,
      "x-paisarule-ingress-nonce": nonce,
      "x-paisarule-ingress-signature": signature
    });

    return headers;
  }

  return Object.freeze({ sign });
}

module.exports = {
  createUsernameGatewaySigner
};