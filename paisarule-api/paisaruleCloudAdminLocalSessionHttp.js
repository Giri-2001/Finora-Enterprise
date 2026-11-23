"use strict";

// PAISARULE R58-G29-R9-D22
// Localhost-only Cloud Admin session verification and logout.
// Disabled by default. Does not register an HTTP listener.
// A valid server-side session is mandatory.

const SESSION = "/admin/local/v1/session";
const LOGOUT = "/admin/local/v1/logout";

const TOKEN = /^Bearer ([0-9a-f]{64})$/;

function reply(res, status, body) {
  const data = JSON.stringify(body);

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
    "Cache-Control": "no-store",
    "Pragma": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer"
  });

  res.end(data);
}

function isLocal(req) {
  const address = req.socket?.remoteAddress;

  if (address !== "127.0.0.1" &&
      address !== "::1" &&
      address !== "::ffff:127.0.0.1") {
    return false;
  }

  const host = req.headers?.host || "";

  return /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host);
}

function createCloudAdminLocalSessionHttp(options = {}) {
  const enabled = options.enabled === true;

  if (!enabled) {
    return async function disabled(req, res, pathname) {
      if (pathname !== SESSION && pathname !== LOGOUT) {
        return false;
      }

      reply(res, 503, {
        success: false,
        error: "LOCAL_SESSION_DISABLED"
      });

      return true;
    };
  }

  if (process.env.RAILWAY_PROJECT_ID) {
    throw Error("RAILWAY_ENVIRONMENT_DENIED");
  }

  const service = options.service;
  const allowedOrigins = options.allowedOrigins;

  if (!service ||
      typeof service.verifySession !== "function" ||
      typeof service.disconnect !== "function" ||
      !Array.isArray(allowedOrigins) ||
      allowedOrigins.length === 0 ||
      allowedOrigins.some(origin =>
        typeof origin !== "string" ||
        !/^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/.test(origin)
      )) {
    throw Error("LOCAL_SESSION_CONFIGURATION_INVALID");
  }

  return async function handle(req, res, pathname) {
    if (pathname !== SESSION && pathname !== LOGOUT) {
      return false;
    }

    if (!isLocal(req)) {
      reply(res, 403, {
        success: false,
        error: "LOCALHOST_REQUIRED"
      });
      return true;
    }

    const origin = req.headers?.origin;

    if (typeof origin !== "string" ||
        !allowedOrigins.includes(origin)) {
      reply(res, 403, {
        success: false,
        error: "ORIGIN_NOT_ALLOWED"
      });
      return true;
    }

    const expectedMethod =
      pathname === SESSION ? "GET" : "POST";

    if (req.method !== expectedMethod) {
      reply(res, 405, {
        success: false,
        error: "METHOD_NOT_ALLOWED"
      });
      return true;
    }

    const match = TOKEN.exec(
      req.headers?.authorization || ""
    );

    if (!match) {
      reply(res, 401, {
        success: false,
        error: "ADMIN_SESSION_REQUIRED"
      });
      return true;
    }

    try {
      const token = match[1];

      // Service must check persistent DB session,
      // expiry, revocation and active Master Admin.
      const verified = await service.verifySession(token);

      if (!verified ||
          verified.role !== "MASTER_ADMIN" ||
          verified.adminId !== "paisarule-master-admin" ||
          verified.active !== true ||
          verified.stepUpVerified !== true ||
          typeof verified.sessionId !== "string" ||
          !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(
            verified.sessionId
          )) {
        reply(res, 401, {
          success: false,
          error: "ADMIN_SESSION_INVALID"
        });
        return true;
      }

      if (pathname === SESSION) {
        reply(res, 200, {
          success: true,
          authenticated: true
        });
        return true;
      }

      const disconnected = await service.disconnect(token);

      if (!disconnected ||
          disconnected.success !== true) {
        reply(res, 503, {
          success: false,
          error: "ADMIN_LOGOUT_UNCONFIRMED"
        });
        return true;
      }

      reply(res, 200, {
        success: true,
        authenticated: false
      });

      return true;
    } catch {
      reply(res, 503, {
        success: false,
        error: "ADMIN_SESSION_UNAVAILABLE"
      });

      return true;
    }
  };
}

module.exports = {
  createCloudAdminLocalSessionHttp
};