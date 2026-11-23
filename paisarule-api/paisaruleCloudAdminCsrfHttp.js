"use strict";

const PATH = "/admin/cloud/v1/csrf";

function reply(res, status, payload) {
  const body = JSON.stringify(payload);

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "Pragma": "no-cache",
    "X-Content-Type-Options": "nosniff"
  });

  res.end(body);
}

function createCloudAdminCsrfHttp(options = {}) {
  if (options.enabled !== true) {
    return async function disabled(req, res, path) {
      if (path !== PATH) return false;

      reply(res, 503, {
        success: false,
        error: "CLOUD_ADMIN_CSRF_DISABLED"
      });

      return true;
    };
  }

  const service = options.csrfService;

  if (!service || typeof service.issue !== "function") {
    throw Error("CSRF_SERVICE_REQUIRED");
  }

  return async function handle(req, res, path) {
    if (path !== PATH) return false;

    if (req.url !== PATH) {
      reply(res, 403, {
        success: false,
        error: "CSRF_PATH_DENIED"
      });
      return true;
    }

    if (req.method !== "GET") {
      reply(res, 405, {
        success: false,
        error: "METHOD_NOT_ALLOWED"
      });
      return true;
    }

    let result;

    try {
      result = await service.issue(req, res);
    } catch {
      reply(res, 503, {
        success: false,
        error: "CSRF_SERVICE_UNAVAILABLE"
      });
      return true;
    }

    if (
      !result ||
      result.success !== true ||
      typeof result.csrfToken !== "string" ||
      !Number.isSafeInteger(result.expiresAt)
    ) {
      reply(res, 403, {
        success: false,
        error: "CSRF_ISSUANCE_DENIED"
      });
      return true;
    }

    reply(res, 200, {
      success: true,
      csrfToken: result.csrfToken,
      expiresAt: result.expiresAt
    });

    return true;
  };
}

module.exports = Object.freeze({
  PATH,
  createCloudAdminCsrfHttp
});