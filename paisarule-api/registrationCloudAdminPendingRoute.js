"use strict";

const { createRegistrationAdminPendingHttpRoute } =
  require("./registrationAdminPendingHttpRoute");

const ROUTE = "/registration/admin/applications/pending";
const ADMIN_HOST = "durgiri-admin.paisarule.com";
const ADMIN_ORIGIN = "https://" + ADMIN_HOST;

function trustedAdminOrigin(req) {
  const h = req && req.headers;
  if (!h || h.host !== ADMIN_HOST) return false;
  if (h.origin !== undefined && h.origin !== ADMIN_ORIGIN) {
    return false;
  }
  const site = h["sec-fetch-site"];
  return site === undefined ||
    site === "same-origin" || site === "none";
}

function denyOrigin(res) {
  res.writeHead(403, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(JSON.stringify({
    success: false, error: "ADMIN_ORIGIN_NOT_ALLOWED"
  }));
}

function deny(res) {
  res.writeHead(503, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(JSON.stringify({
    success: false, error: "CLOUD_ADMIN_PENDING_DISABLED"
  }));
}

function createRegistrationCloudAdminPendingRoute(options = {}) {
  if (options.enabled !== true) {
    return async function disabled(req, res) {
      if (!req || req.url !== ROUTE) return false;
      deny(res);
      return true;
    };
  }

  const { pool, registrationAuth } = options;
  if (!pool || typeof pool.connect !== "function" ||
      !registrationAuth ||
      typeof registrationAuth.authenticateRead !== "function") {
    throw new Error("CLOUD_ADMIN_PENDING_DEPENDENCIES_REQUIRED");
  }

  const pending = createRegistrationAdminPendingHttpRoute({
    pool,
    authenticateAdmin: req => registrationAuth.authenticateRead(req)
  });

  return async function handle(req, res) {
    if (!req || req.url !== ROUTE) return false;
    if (!trustedAdminOrigin(req)) {
      denyOrigin(res);
      return true;
    }
    await pending(req, res);
    return true;
  };
}

module.exports = Object.freeze({
  createRegistrationCloudAdminPendingRoute
});
