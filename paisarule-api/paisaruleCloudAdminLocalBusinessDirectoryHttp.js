"use strict";

// PAISARULE D82 - authenticated local directory transport.
// No listener, database connection, or production activation.

const PATH = "/admin/local/v1/businesses";
const TOKEN = /^Bearer ([0-9a-f]{64})$/;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function send(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(body);
}

function createCloudAdminLocalBusinessDirectoryHttp(options = {}) {
  const service = options.sessionService;
  const reads = options.businessDirectoryReads;

  if (!service ||
      typeof service.verifySession !== "function" ||
      !reads ||
      typeof reads.list !== "function") {
    throw Error("DIRECTORY_DEPENDENCIES_REQUIRED");
  }

  return async function handle(req, res, pathname) {
    if (pathname !== PATH) return false;

    if (req.method !== "GET") {
      send(res, 405, {
        success: false,
        error: "METHOD_NOT_ALLOWED"
      });
      return true;
    }

    if (req.url !== PATH) {
      send(res, 400, {
        success: false,
        error: "DIRECTORY_QUERY_NOT_SUPPORTED"
      });
      return true;
    }

    const match = TOKEN.exec(req.headers?.authorization || "");

    if (!match) {
      send(res, 401, {
        success: false,
        error: "ADMIN_SESSION_REQUIRED"
      });
      return true;
    }

    let admin;

    try {
      admin = await service.verifySession(match[1]);
    } catch {
      send(res, 503, {
        success: false,
        error: "ADMIN_SESSION_UNAVAILABLE"
      });
      return true;
    }

    if (!admin ||
        admin.role !== "MASTER_ADMIN" ||
        admin.adminId !== "paisarule-master-admin" ||
        admin.active !== true ||
        admin.stepUpVerified !== true ||
        !UUID.test(String(admin.sessionId || ""))) {
      send(res, 401, {
        success: false,
        error: "ADMIN_SESSION_INVALID"
      });
      return true;
    }

    try {
      const result = await reads.list({ admin, limit: 100 });

      if (!result ||
          result.source !== "LOCAL_TEST_ONLY" ||
          !Array.isArray(result.records) ||
          result.records.length > 100 ||
          result.count !== result.records.length) {
        throw Error("INVALID_DIRECTORY_RESULT");
      }

      send(res, 200, {
        success: true,
        source: "LOCAL_TEST_ONLY",
        records: result.records,
        count: result.count
      });
    } catch {
      send(res, 503, {
        success: false,
        error: "LOCAL_DIRECTORY_UNAVAILABLE"
      });
    }

    return true;
  };
}

module.exports = Object.freeze({
  PATH,
  createCloudAdminLocalBusinessDirectoryHttp
});