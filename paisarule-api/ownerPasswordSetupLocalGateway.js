"use strict";

// PAISARULE J5-F2-R14-E4-B
// Source-only Local Password Setup Gateway.
//
// No HTTP listener is started by this module.
// No database or email actions occur at import time.
// Default: disabled.
//
// This code is restricted to isolated localhost
// testing. Do not deploy as a public rate limiter.

const {
  createOwnerPasswordSetupHttpRoute
} = require("./ownerPasswordSetupHttpRoute");

const {
  LOCAL_ORIGINS,
  isAllowedOwnerSetupLocalOrigin,
  ownerSetupLocalCorsHeaders
} = require("./ownerPasswordSetupLocalOrigin");

const {
  createOwnerPasswordSetupLocalRateLimiter
} = require("./ownerPasswordSetupLocalRateLimiter");

const {
  createOwnerPasswordSetupTokenRateLimiter
} = require("./ownerPasswordSetupTokenRateLimiter");

const PATH = "/registration/owner/setup-password";

function send(res, status) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff"
  });

  res.end(JSON.stringify({
    success: false,
    error: "PASSWORD_SETUP_UNAVAILABLE"
  }));
}

function createOwnerPasswordSetupLocalGateway({
  enabled = false,
  activationReady = false,
  pool,
  activate,
  now = Date.now
} = {}) {
  if (
    !pool ||
    typeof pool.connect !== "function"
  ) {
    throw new Error("DATABASE_POOL_REQUIRED");
  }

  // Both limits are shared by all allowed origins
  // within this Gateway instance.
  const requestLimit =
    createOwnerPasswordSetupLocalRateLimiter({
      now
    });

  const tokenLimit =
    createOwnerPasswordSetupTokenRateLimiter({
      now
    });

  const handlers = new Map();

  for (const origin of LOCAL_ORIGINS) {
    const options = {
      enabled,
      activationReady,
      localDevelopment: true,
      allowedOrigin: origin,
      pool,
      rateLimit: requestLimit,
      tokenRateLimit: tokenLimit
    };

    if (activate !== undefined) {
      if (typeof activate !== "function") {
        throw new Error("ACTIVATION_HANDLER_INVALID");
      }

      options.activate = activate;
    }

    handlers.set(
      origin,
      createOwnerPasswordSetupHttpRoute(options)
    );
  }

  return async function handle(req, res) {
    // No query strings: setup token must only be
    // submitted in the POST JSON body.
    if (!req || req.url !== PATH) {
      return send(res, 404);
    }

    if (
      enabled !== true ||
      activationReady !== true
    ) {
      return send(res, 503);
    }

    if (!isAllowedOwnerSetupLocalOrigin(req)) {
      return send(res, 403);
    }

    if (
      req.method !== "POST" &&
      req.method !== "OPTIONS"
    ) {
      return send(res, 405);
    }

    const cors = ownerSetupLocalCorsHeaders(req);

    if (!cors) {
      return send(res, 403);
    }

    if (req.method === "OPTIONS") {
      const method =
        req.headers["access-control-request-method"];

      const requestedHeaders =
        req.headers["access-control-request-headers"];

      if (
        method !== "POST" ||
        typeof requestedHeaders !== "string" ||
        requestedHeaders.trim().toLowerCase() !==
          "content-type"
      ) {
        return send(res, 403);
      }

      for (const [name, value] of Object.entries(cors)) {
        res.setHeader(name, value);
      }

      res.writeHead(204);
      res.end();
      return;
    }

    // Attach CORS only after strict peer, Host and
    // Origin checks have succeeded.
    for (const [name, value] of Object.entries(cors)) {
      res.setHeader(name, value);
    }

    const handler = handlers.get(req.headers.origin);

    if (!handler) {
      return send(res, 403);
    }

    return handler(req, res);
  };
}

module.exports = Object.freeze({
  createOwnerPasswordSetupLocalGateway
});