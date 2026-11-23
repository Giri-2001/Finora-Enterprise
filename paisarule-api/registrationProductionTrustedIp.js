"use strict";
const { isIP } = require("node:net");

// PAISARULE D229: fail-closed proxy IP boundary.
// The deployment must independently verify that
// its trusted proxy OVERWRITES X-Forwarded-For.
// Never trust a client-supplied forwarding chain.

function createProductionTrustedIpResolver(options = {}) {
  const peers = options.trustedProxyIps;
  if (options.proxyHeaderVerified !== true ||
      !Array.isArray(peers) || peers.length === 0 ||
      peers.some(ip => typeof ip !== "string" || !isIP(ip))) {
    throw new Error("TRUSTED_PROXY_NOT_VERIFIED");
  }
  const trusted = new Set(peers);

  return function resolve(req) {
    const socket = req && req.socket;
    const headers = req && req.headers;
    if (!socket || !headers ||
        !trusted.has(socket.remoteAddress)) return null;

    const forwarded = headers["x-forwarded-for"];
    if (typeof forwarded !== "string" ||
        forwarded !== forwarded.trim() ||
        forwarded.includes(",") ||
        !isIP(forwarded)) return null;

    return forwarded;
  };
}

module.exports = Object.freeze({
  createProductionTrustedIpResolver
});
