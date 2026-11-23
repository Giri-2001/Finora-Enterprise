"use strict";

// PAISARULE R58-G29-R9-D75
// Local-only, read-only registration history HTTP contract.
// Not mounted by the gateway or production server.
// No DB pool, listener, approval, rejection or write operation.

const PATH = "/admin/local/v1/applications/history";
const TOKEN = /^Bearer ([0-9a-f]{64})$/;
const STATUSES = new Set([
  "ALL", "PENDING", "APPROVED", "REJECTED"
]);

function respond(res, status, body) {
  const payload = JSON.stringify(body);

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
    "Pragma": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer"
  });

  res.end(payload);
}

function isLocal(req) {
  const peer = req.socket?.remoteAddress;
  const host = req.headers?.host || "";

  return (
    peer === "127.0.0.1" ||
    peer === "::1" ||
    peer === "::ffff:127.0.0.1"
  ) && /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host);
}

function createCloudAdminLocalHistoryHttp(options = {}) {
  const enabled = options.enabled === true;

  if (!enabled) {
    return async function disabled(req, res, pathname) {
      if (pathname !== PATH) return false;
      respond(res, 503, {
        success: false,
        error: "LOCAL_HISTORY_DISABLED"
      });
      return true;
    };
  }

  if (process.env.RAILWAY_PROJECT_ID ||
      process.env.RAILWAY_ENVIRONMENT_ID) {
    throw Error("PRODUCTION_ENVIRONMENT_DENIED");
  }

  const service = options.sessionService;
  const reads = options.registrationReads;
  const origins = options.allowedOrigins;

  if (!service ||
      typeof service.verifySession !== "function" ||
      !reads ||
      typeof reads.listHistory !== "function" ||
      !Array.isArray(origins) ||
      origins.length === 0 ||
      origins.some(origin =>
        typeof origin !== "string" ||
        !/^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/.test(origin)
      )) {
    throw Error("LOCAL_HISTORY_CONFIGURATION_INVALID");
  }

  return async function handle(req, res, pathname) {
    if (pathname !== PATH) return false;

    if (!isLocal(req)) {
      respond(res, 403, {
        success: false,
        error: "LOCALHOST_REQUIRED"
      });
      return true;
    }

    if (!origins.includes(req.headers?.origin)) {
      respond(res, 403, {
        success: false,
        error: "ORIGIN_NOT_ALLOWED"
      });
      return true;
    }

    if (req.method !== "GET") {
      respond(res, 405, {
        success: false,
        error: "METHOD_NOT_ALLOWED"
      });
      return true;
    }

    const match = TOKEN.exec(
      req.headers?.authorization || ""
    );

    if (!match) {
      respond(res, 401, {
        success: false,
        error: "ADMIN_SESSION_REQUIRED"
      });
      return true;
    }

    // Authenticate before any registration repository call.
    let admin = null;

    try {
      admin = await service.verifySession(match[1]);
    } catch {
      admin = null;
    }

    if (!admin ||
        admin.role !== "MASTER_ADMIN" ||
        admin.adminId !== "paisarule-master-admin" ||
        admin.active !== true ||
        admin.stepUpVerified !== true ||
        typeof admin.sessionId !== "string" ||
        !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
          .test(admin.sessionId)) {
      respond(res, 403, {
        success: false,
        error: "MASTER_ADMIN_ACCESS_DENIED"
      });
      return true;
    }

    let status;

    try {
      const url = new URL(req.url || PATH, "http://localhost");
      const keys = [...url.searchParams.keys()];

      if (url.pathname !== PATH ||
          keys.length > 1 ||
          keys.some(key => key !== "status")) {
        throw Error("INVALID_QUERY");
      }

      status = url.searchParams.get("status") || "ALL";

      if (!STATUSES.has(status)) {
        throw Error("INVALID_STATUS");
      }
    } catch {
      respond(res, 400, {
        success: false,
        error: "INVALID_HISTORY_FILTER"
      });
      return true;
    }

    try {
      const rows = await reads.listHistory({
        adminId: admin.adminId,
        status,
        limit: 100
      });

      if (!Array.isArray(rows) || rows.length > 100) {
        throw Error("INVALID_HISTORY_RESULT");
      }

      respond(res, 200, {
        success: true,
        applications: rows,
        count: rows.length,
        status
      });
    } catch {
      respond(res, 503, {
        success: false,
        error: "REGISTRATION_HISTORY_UNAVAILABLE"
      });
    }

    return true;
  };
}

module.exports = Object.freeze({
  PATH,
  createCloudAdminLocalHistoryHttp
});