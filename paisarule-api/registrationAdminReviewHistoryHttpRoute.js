"use strict";

// PAISARULE C5-T2-R13-I2
// Read-only History HTTP handler.
// Not mounted on server until separately authorized.
// Database credentials and raw errors are never returned.

const {
  listRegistrationReviewHistory
} = require("./registrationAdminReviewHistoryRepository");

const ROUTE = "/registration/admin/applications/history";

const STATUSES = new Set([
  "ALL",
  "PENDING",
  "APPROVED",
  "REJECTED"
]);

function respond(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Pragma": "no-cache"
  });
  res.end(JSON.stringify(body));
}

function parseRequestUrl(rawUrl) {
  if (
    typeof rawUrl !== "string" ||
    rawUrl.length > 256 ||
    rawUrl.includes("#")
  ) {
    return null;
  }

  let url;

  try {
    url = new URL(rawUrl, "http://localhost");
  } catch {
    return null;
  }

  if (url.pathname !== ROUTE) {
    return null;
  }

  if (
    !rawUrl.startsWith(ROUTE) ||
    (rawUrl.length > ROUTE.length &&
     rawUrl[ROUTE.length] !== "?")
  ) {
    return null;
  }

  const keys = [...url.searchParams.keys()];

  if (
    keys.length > 2 ||
    new Set(keys).size !== keys.length ||
    keys.some((key) => key !== "status" && key !== "limit")
  ) {
    return { error: "INVALID_HISTORY_QUERY" };
  }

  const status = url.searchParams.get("status") ?? "ALL";
  const rawLimit = url.searchParams.get("limit") ?? "100";

  if (
    !STATUSES.has(status) ||
    !/^[1-9][0-9]{0,2}$/.test(rawLimit)
  ) {
    return { error: "INVALID_HISTORY_QUERY" };
  }

  const limit = Number(rawLimit);

  if (limit < 1 || limit > 100) {
    return { error: "INVALID_HISTORY_QUERY" };
  }

  return { status, limit };
}

function createRegistrationAdminReviewHistoryHttpRoute({
  authenticateAdmin,
  pool,
  list = listRegistrationReviewHistory
}) {
  if (typeof authenticateAdmin !== "function") {
    throw new Error("ADMIN_AUTHENTICATOR_REQUIRED");
  }

  if (!pool || typeof pool.connect !== "function") {
    throw new Error("DATABASE_POOL_REQUIRED");
  }

  if (typeof list !== "function") {
    throw new Error("HISTORY_REPOSITORY_REQUIRED");
  }

  return async function handle(req, res) {
    const parsed = parseRequestUrl(req.url);

    if (parsed === null) {
      respond(res, 404, {
        success: false,
        error: "NOT_FOUND"
      });
      return;
    }

    if (req.method !== "GET") {
      respond(res, 405, {
        success: false,
        error: "METHOD_NOT_ALLOWED"
      });
      return;
    }

    // Authenticate before accessing the database.
    let principal = null;

    try {
      principal = await authenticateAdmin(req);
    } catch {
      principal = null;
    }

    if (
      !principal ||
      principal.authenticated !== true ||
      principal.role !== "PAISARULE_ADMIN" ||
      principal.canReviewRegistrations !== true
    ) {
      respond(res, 403, {
        success: false,
        error: "ADMIN_ACCESS_DENIED"
      });
      return;
    }

    if ("error" in parsed) {
      respond(res, 400, {
        success: false,
        error: parsed.error
      });
      return;
    }

    try {
      const result = await list({
        pool,
        authorized: true,
        status: parsed.status,
        limit: parsed.limit
      });

      if (
        !result ||
        !Array.isArray(result.applications) ||
        result.applications.length > parsed.limit ||
        result.count !== result.applications.length ||
        result.status !== parsed.status
      ) {
        throw new Error("INVALID_HISTORY_RESULT");
      }

      respond(res, 200, {
        success: true,
        applications: result.applications,
        count: result.count,
        status: result.status
      });
    } catch {
      respond(res, 503, {
        success: false,
        error: "HISTORY_SERVICE_UNAVAILABLE"
      });
    }
  };
}

module.exports = {
  ROUTE,
  createRegistrationAdminReviewHistoryHttpRoute
};