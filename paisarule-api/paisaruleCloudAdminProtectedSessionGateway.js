"use strict";

/*
 * PAISARULE D104
 * Access-protected Cloud Admin Session Gateway.
 *
 * Not registered in server.js.
 * No listener or production deployment.
 */

const {
  SESSION,
  LOGOUT,
  createCloudAdminCloudSessionHttp
} = require("./paisaruleCloudAdminCloudSessionHttp");

function deny(res, status, error) {
  const body = JSON.stringify({
    success: false,
    error
  });

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });

  res.end(body);
}

function createCloudAdminProtectedSessionGateway(options = {}) {
  if (options.enabled !== true) {
    return async function disabled(req, res, pathname) {
      if (pathname !== SESSION && pathname !== LOGOUT) {
        return false;
      }

      deny(res, 503, "CLOUD_ADMIN_GATEWAY_DISABLED");
      return true;
    };
  }

  const verifyAccess = options.verifyAccess;
  const sessionService = options.sessionService;
  const verifyCsrf = options.verifyCsrf;

  if (
    typeof verifyAccess !== "function" ||
    !sessionService ||
    typeof sessionService.verifySession !== "function" ||
    typeof sessionService.disconnect !== "function" ||
    typeof verifyCsrf !== "function"
  ) {
    throw Error("CLOUD_GATEWAY_DEPENDENCIES_REQUIRED");
  }

  const sessionHandler = createCloudAdminCloudSessionHttp({
    enabled: true,
    sessionService,
    verifyCsrf
  });

  return async function handle(req, res, pathname) {
    if (pathname !== SESSION && pathname !== LOGOUT) {
      return false;
    }

    // Access must be proven before session state is read.
    let allowed = false;

    try {
      allowed = await verifyAccess(req) === true;
    } catch {
      allowed = false;
    }

    if (!allowed) {
      deny(res, 403, "CLOUDFLARE_ACCESS_REQUIRED");
      return true;
    }

    try {
      return await sessionHandler(req, res, pathname);
    } catch {
      if (!res.headersSent) {
        deny(res, 503, "ADMIN_SESSION_UNAVAILABLE");
      }
      return true;
    }
  };
}

module.exports = Object.freeze({
  createCloudAdminProtectedSessionGateway
});