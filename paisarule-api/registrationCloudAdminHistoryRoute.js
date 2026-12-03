"use strict";

const {
  createRegistrationAdminReviewHistoryHttpRoute
} = require("./registrationAdminReviewHistoryHttpRoute");

const ROUTE = "/registration/admin/applications/history";
const HOST = "durgiri-admin.paisarule.com";
const ORIGIN = "https://" + HOST;

function reply(res, status, error) {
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

function createRegistrationCloudAdminHistoryRoute(options = {}) {
  const enabled = options.enabled === true;

  const {
    pool,
    registrationAuth
  } = options;

  let handler = null;

  if (enabled) {
    if (
      !pool ||
      typeof pool.connect !== "function" ||
      !registrationAuth ||
      typeof registrationAuth.authenticateRead !== "function"
    ) {
      throw Error("CLOUD_HISTORY_DEPENDENCIES_REQUIRED");
    }

    handler = createRegistrationAdminReviewHistoryHttpRoute({
      pool,
      authenticateAdmin: req =>
        registrationAuth.authenticateRead(req)
    });
  }

  return async function handle(req, res) {
    const target = req?.url;

    if (
      typeof target !== "string" ||
      (
        target !== ROUTE &&
        !target.startsWith(ROUTE + "?")
      )
    ) {
      return false;
    }

    if (!enabled || !handler) {
      return reply(
        res, 503,
        "CLOUD_ADMIN_HISTORY_DISABLED"
      );
    }

    const h = req.headers || {};

    if (
      h.host !== HOST ||
      (
        h.origin !== undefined &&
        h.origin !== ORIGIN
      ) ||
      (
        h["sec-fetch-site"] !== undefined &&
        h["sec-fetch-site"] !== "same-origin" &&
        h["sec-fetch-site"] !== "none"
      )
    ) {
      return reply(
        res, 403,
        "ADMIN_ORIGIN_NOT_ALLOWED"
      );
    }

    await handler(req, res);

    return true;
  };
}

module.exports = Object.freeze({
  createRegistrationCloudAdminHistoryRoute
});