"use strict";

const { isIP } = require("node:net");

const {
  ROUTES
} = require("./registrationSignedGatewayCore");

// Only requests authenticated by this dispatcher
// may supply a trusted registration client IP.
const authenticatedRequests = new WeakSet();

function resolveSignedRegistrationIp(req) {
  if (
    !req ||
    typeof req !== "object" ||
    !authenticatedRequests.has(req)
  ) {
    return null;
  }

  const ip = req.verifiedRegistrationIp;

  return typeof ip === "string" && isIP(ip)
    ? ip
    : null;
}

function deny(res, status, error) {
  if (res.writableEnded) return true;

  res.setHeader("Connection", "close");

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });

  res.end(JSON.stringify({
    success: false,
    error
  }));

  return true;
}

function createSignedRegistrationHandlers(options = {}) {
  const { handlers, adapter } = options;

  if (!handlers || typeof handlers !== "object") {
    throw new TypeError("HANDLERS_REQUIRED");
  }

  const wrapped = Object.create(null);

  for (const path of ROUTES) {
    const route = handlers[path];

    if (!route || typeof route.handle !== "function") {
      throw new TypeError("REGISTRATION_ROUTE_MISSING");
    }

    wrapped[path] = Object.freeze({
      async handle(req, res) {
        if (req && typeof req.on === "function") {
          req.on("error", () => {});
        }

        if (
          !adapter ||
          typeof adapter.authenticate !== "function"
        ) {
          return deny(
            res, 503, "SIGNED_GATEWAY_NOT_READY"
          );
        }

        let verified;

        try {
          verified = await adapter.authenticate(req);
        } catch (_) {
          return deny(
            res, 503, "SIGNED_GATEWAY_UNAVAILABLE"
          );
        }

        if (
          !verified ||
          typeof verified !== "object" ||
          verified.method !== "POST" ||
          verified.url !== path ||
          typeof verified.verifiedRegistrationIp !== "string" ||
          !isIP(verified.verifiedRegistrationIp)
        ) {
          return deny(
            res, 403, "SIGNED_GATEWAY_DENIED"
          );
        }

        if (res.writableEnded || res.destroyed) {
          return true;
        }

        authenticatedRequests.add(verified);

        try {
          return await route.handle(verified, res);
        } finally {
          authenticatedRequests.delete(verified);
        }
      }
    });
  }

  return Object.freeze(wrapped);
}

module.exports = Object.freeze({
  createSignedRegistrationHandlers,
  resolveSignedRegistrationIp
});