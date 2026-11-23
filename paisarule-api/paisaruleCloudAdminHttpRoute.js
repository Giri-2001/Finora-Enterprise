"use strict";

// PAISARULE_C_ADMIN_R11_F1
// Cloud Admin HTTP transport.
// Requires explicit server activation.
// Approval and rejection are always disabled here.

const PATHS = new Set([
  "/admin/v1/applications/pending",
  "/admin/v1/applications/history",
  "/admin/v1/applications/review"
]);

function send(res, status, data) {
  const body = JSON.stringify(data);

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY"
  });

  res.end(body);
}

function createCloudAdminHttpRoute(options = {}) {
  const enabled = options.enabled === true;
  const service = options.service || null;

  if (
    enabled &&
    (!service || typeof service.dispatch !== "function")
  ) {
    throw new Error("CLOUD_ADMIN_SERVICE_REQUIRED");
  }

  return async function handle(req, res, pathname) {
    if (!PATHS.has(pathname)) {
      return false;
    }

    if (!enabled) {
      send(res, 503, {
        success: false,
        error: "CLOUD_ADMIN_NOT_ACTIVATED"
      });
      return true;
    }

    if (pathname === "/admin/v1/applications/review") {
      send(res, 503, {
        success: false,
        error: "CLOUD_ADMIN_REVIEW_DISABLED"
      });
      return true;
    }

    if (req.method !== "GET") {
      send(res, 405, {
        success: false,
        error: "METHOD_NOT_ALLOWED"
      });
      return true;
    }

    try {
      const url = new URL(
        req.url || pathname,
        "http://localhost"
      );

      if (url.searchParams.getAll("status").length > 1) {
        send(res, 400, {
          success: false,
          error: "INVALID_HISTORY_FILTER"
        });
        return true;
      }

      const result = await service.dispatch({
        method: req.method,
        path: pathname,
        headers: {
          authorization: req.headers?.authorization
        },
        query: {
          status: url.searchParams.get("status") || "ALL"
        }
      });

      if (
        !result ||
        !Number.isInteger(result.status) ||
        result.status < 200 ||
        result.status > 599 ||
        !result.body ||
        typeof result.body !== "object"
      ) {
        throw new Error("INVALID_ADMIN_SERVICE_RESPONSE");
      }

      send(res, result.status, result.body);
    } catch {
      send(res, 503, {
        success: false,
        error: "CLOUD_ADMIN_UNAVAILABLE"
      });
    }

    return true;
  };
}

module.exports = {
  createCloudAdminHttpRoute
};