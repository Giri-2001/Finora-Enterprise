"use strict";

// PAISARULE J5-F2-R14-E2-R2
// Local development only. Origin checking is not authentication.
// No database, network, server startup or email execution.

const LOCAL_ORIGINS = Object.freeze([
  "http://localhost:5173",
  "http://127.0.0.1:5173"
]);

const LOOPBACK_PEERS = new Set([
  "127.0.0.1",
  "::1",
  "::ffff:127.0.0.1"
]);

function isAllowedOwnerSetupLocalOrigin(req) {
  if (
    !req ||
    !req.socket ||
    !req.headers ||
    typeof req.headers !== "object"
  ) {
    return false;
  }

  if (!LOOPBACK_PEERS.has(req.socket.remoteAddress)) {
    return false;
  }

  const origin = req.headers.origin;

  if (
    typeof origin !== "string" ||
    !LOCAL_ORIGINS.includes(origin)
  ) {
    return false;
  }

  if (req.headers.host !== "127.0.0.1:55439") {
    return false;
  }

  return true;
}

function ownerSetupLocalCorsHeaders(req) {
  if (!isAllowedOwnerSetupLocalOrigin(req)) {
    return null;
  }

  return Object.freeze({
    "Access-Control-Allow-Origin": req.headers.origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Max-Age": "0",
    "Vary": "Origin",
    "Cache-Control": "no-store"
  });
}

module.exports = Object.freeze({
  LOCAL_ORIGINS,
  isAllowedOwnerSetupLocalOrigin,
  ownerSetupLocalCorsHeaders
});