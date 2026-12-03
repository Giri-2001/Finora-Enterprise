"use strict";

const {
  createRegistrationAdminReviewHttpRoute
} = require("./registrationAdminReviewHttpRoute");

const {
  createCloudRegistrationReviewRepository
} = require("./registrationCloudAdminReviewRepository");

const ROUTE =
  "/registration/admin/applications/review";

const HOST =
  "durgiri-admin.paisarule.com";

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

function createRegistrationCloudAdminReviewRoute(
  options = {}
) {
  let handler = null;

  if (options.enabled === true) {
    const {
      pool,
      registrationAuth,
      databaseName,
      databaseRole
    } = options;

    if (
      !registrationAuth ||
      typeof registrationAuth.authenticateWrite !== "function"
    ) {
      throw Error("CLOUD_REVIEW_AUTH_REQUIRED");
    }

    const review = createCloudRegistrationReviewRepository({
      databaseName,
      databaseRole
    });

    handler = createRegistrationAdminReviewHttpRoute({
      pool,
      review,

      authenticateAdmin: req =>
        registrationAuth.authenticateWrite(req)
    });
  }

  return async function handle(req, res) {
    if (
      typeof req?.url !== "string" ||
      req.url.split("?")[0] !== ROUTE
    ) {
      return false;
    }

    if (!handler) {
      return reply(
        res,503,"CLOUD_ADMIN_REVIEW_DISABLED"
      );
    }

    const h = req.headers || {};

    if (
      h.host !== HOST ||
      h.origin !== ORIGIN ||
      (
        h["sec-fetch-site"] !== undefined &&
        h["sec-fetch-site"] !== "same-origin"
      )
    ) {
      return reply(
        res,403,"ADMIN_ORIGIN_NOT_ALLOWED"
      );
    }

    if (req.url !== ROUTE) {
      return reply(
        res,400,"INVALID_REVIEW_TARGET"
      );
    }

    await handler(req,res);
    return true;
  };
}

module.exports = Object.freeze({
  createRegistrationCloudAdminReviewRoute
});