"use strict";

// PAISARULE C5-T2-R13-C
// Admin authentication required before reading request body.
// Does not create routes or make database connections by itself.

const {
  reviewRegistrationApplication
} = require("./registrationAdminReviewRepository");

const ROUTE = "/registration/admin/applications/review";
const MAX_BODY_BYTES = 2048;

function respond(res, status, value) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(JSON.stringify(value));
}

function createRegistrationAdminReviewHttpRoute({
  authenticateAdmin,
  pool,
  review = reviewRegistrationApplication
}) {
  if (typeof authenticateAdmin !== "function") {
    throw new Error("ADMIN_AUTHENTICATOR_REQUIRED");
  }
  if (!pool || typeof pool.connect !== "function") {
    throw new Error("DATABASE_POOL_REQUIRED");
  }
  if (typeof review !== "function") {
    throw new Error("REVIEW_REPOSITORY_REQUIRED");
  }

  return async function handle(req, res) {
    if (req.url !== ROUTE) {
      respond(res, 404, {
        success: false,
        error: "NOT_FOUND"
      });
      return;
    }

    if (req.method !== "POST") {
      respond(res, 405, {
        success: false,
        error: "METHOD_NOT_ALLOWED"
      });
      return;
    }

    // Authenticate and authorize BEFORE consuming untrusted JSON.
    let principal;
    try {
      principal = await authenticateAdmin(req);
    } catch {
      principal = null;
    }

    if (
      !principal ||
      principal.authenticated !== true ||
      principal.role !== "PAISARULE_ADMIN" ||
      principal.canReviewRegistrations !== true ||
      typeof principal.reviewerId !== "string" ||
      !/^[A-Za-z0-9._:@-]{3,100}$/.test(principal.reviewerId)
    ) {
      respond(res, 403, {
        success: false,
        error: "ADMIN_ACCESS_DENIED"
      });
      return;
    }

    const contentType = req.headers &&
      req.headers["content-type"];

    if (
      typeof contentType !== "string" ||
      contentType.toLowerCase() !== "application/json"
    ) {
      respond(res, 415, {
        success: false,
        error: "JSON_CONTENT_TYPE_REQUIRED"
      });
      return;
    }

    let body;

    try {
      const chunks = [];
      let bytes = 0;

      for await (const chunk of req) {
        const buffer = Buffer.isBuffer(chunk)
          ? chunk
          : Buffer.from(chunk);

        bytes += buffer.length;

        if (bytes > MAX_BODY_BYTES) {
          throw new Error("BODY_TOO_LARGE");
        }
        chunks.push(buffer);
      }

      if (bytes === 0) {
        throw new Error("INVALID_JSON");
      }

      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch (error) {
      respond(res, error instanceof Error &&
        error.message === "BODY_TOO_LARGE" ? 413 : 400, {
        success: false,
        error: error instanceof Error &&
          error.message === "BODY_TOO_LARGE"
          ? "BODY_TOO_LARGE"
          : "INVALID_JSON"
      });
      return;
    }

    if (
      !body ||
      Array.isArray(body) ||
      typeof body !== "object" ||
      typeof body.registrationIntentId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        .test(body.registrationIntentId) ||
      !["APPROVED", "REJECTED"].includes(body.decision) ||
      (body.decision === "REJECTED" &&
        (typeof body.reason !== "string" ||
         body.reason.trim().length < 10 ||
         body.reason.trim().length > 500)) ||
      (body.decision === "APPROVED" &&
        body.reason !== undefined &&
        body.reason !== null &&
        body.reason !== "")
    ) {
      respond(res, 400, {
        success: false,
        error: "INVALID_REVIEW_REQUEST"
      });
      return;
    }

    try {
      const result = await review({
        pool,
        authorized: true,
        registrationIntentId: body.registrationIntentId,
        decision: body.decision,
        reviewerId: principal.reviewerId,
        reason: body.reason
      });

      if (
        !result ||
        typeof result !== "object" ||
        typeof result.success !== "boolean"
      ) {
        throw new Error("INVALID_REVIEW_RESULT");
      }

      if (!result.success) {
        if (result.status === "NOT_FOUND") {
          respond(res, 404, {
            success: false,
            error: "APPLICATION_NOT_FOUND"
          });
          return;
        }

        if (result.status === "ALREADY_REVIEWED") {
          respond(res, 409, {
            success: false,
            error: "APPLICATION_ALREADY_REVIEWED"
          });
          return;
        }

        throw new Error("UNKNOWN_REVIEW_RESULT");
      }

      if (
        result.status !== body.decision ||
        result.registrationIntentId !== body.registrationIntentId
      ) {
        throw new Error("INVALID_REVIEW_RESULT");
      }

      respond(res, 200, {
        success: true,
        status: result.status,
        registrationIntentId: result.registrationIntentId,
        reviewedAt: result.reviewedAt
      });
    } catch {
      // No SQL errors, credentials or stack traces returned.
      respond(res, 500, {
        success: false,
        error: "REVIEW_SERVICE_UNAVAILABLE"
      });
    }
  };
}

module.exports = {
  ROUTE,
  createRegistrationAdminReviewHttpRoute
};