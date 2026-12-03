"use strict";

// PAISARULE D97
// Cloud Admin session boundary.
// No listener, no database pool, no cookie issuance.
// Disabled by default. Server deployment not enabled.

const HOST = "durgiri-admin.paisarule.com";
const ORIGIN = "https://" + HOST;

const SESSION = "/admin/cloud/v1/session";
const LOGOUT = "/admin/cloud/v1/logout";

const COOKIE = "__Host-pr_admin_session";
const TOKEN = /^[a-f0-9]{64}$/;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function reply(res, status, payload, clearCookie = false) {
  const body = JSON.stringify(payload);

  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "Pragma": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY"
  };

  if (clearCookie) {
    headers["Set-Cookie"] =
      COOKIE + "=; Path=/; Secure; HttpOnly; " +
      "SameSite=Strict; Max-Age=0";
  }

  res.writeHead(status, headers);
  res.end(body);
}

function readSessionCookie(req) {
  const raw = req.headers?.cookie;

  if (typeof raw !== "string" ||
      raw.length > 4096) {
    return null;
  }

  const parts = raw.split(";");
  let found = null;

  for (const part of parts) {
    const index = part.indexOf("=");

    if (index < 0) continue;

    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();

    if (key !== COOKIE) continue;

    if (found !== null || !TOKEN.test(value)) {
      return null;
    }

    found = value;
  }

  return found;
}

function validAdmin(principal) {
  return (
    principal &&
    principal.role === "MASTER_ADMIN" &&
    principal.adminId === "paisarule-master-admin" &&
    principal.active === true &&
    principal.stepUpVerified === true &&
    typeof principal.sessionId === "string" &&
    UUID.test(principal.sessionId)
  );
}

function createCloudAdminCloudSessionHttp(options = {}) {
  if (options.enabled !== true) {
    return async function disabled(req, res, pathname) {
      if (pathname !== SESSION && pathname !== LOGOUT) {
        return false;
      }

      reply(res, 503, {
        success: false,
        error: "CLOUD_ADMIN_SESSION_DISABLED"
      });

      return true;
    };
  }

  const service = options.sessionService;
  const verifyCsrf = options.verifyCsrf;

  if (!service ||
      typeof service.verifySession !== "function" ||
      typeof service.disconnect !== "function" ||
      typeof verifyCsrf !== "function") {
    throw Error("CLOUD_SESSION_DEPENDENCIES_REQUIRED");
  }

  return async function handle(req, res, pathname) {
    if (pathname !== SESSION && pathname !== LOGOUT) {
      return false;
    }

    const host = req.headers?.host;
    const expectedMethod = pathname === SESSION
      ? "GET"
      : "POST";

    if (host !== HOST ||
        req.url !== pathname) {
      reply(res, 403, {
        success: false,
        error: "CLOUD_ORIGIN_DENIED"
      });
      return true;
    }

    if (req.method !== expectedMethod) {
      reply(res, 405, {
        success: false,
        error: "METHOD_NOT_ALLOWED"
      });
      return true;
    }

    const origin = req.headers?.origin;

    // POST always requires exact origin.
    // GET may omit Origin in normal browser navigation.
    if (
      (origin !== undefined && origin !== ORIGIN) ||
      (req.method === "POST" && origin !== ORIGIN)
    ) {
      reply(res, 403, {
        success: false,
        error: "ORIGIN_NOT_ALLOWED"
      });
      return true;
    }

    const fetchSite = req.headers?.["sec-fetch-site"];

    if (fetchSite !== undefined &&
        fetchSite !== "same-origin" &&
        fetchSite !== "none") {
      reply(res, 403, {
        success: false,
        error: "CROSS_SITE_REQUEST_DENIED"
      });
      return true;
    }

    const token = readSessionCookie(req);

    if (!token) {
      reply(res, 401, {
        success: false,
        error: "ADMIN_SESSION_REQUIRED"
      });
      return true;
    }

    let principal;

    try {
      principal = await service.verifySession(token);
    } catch {
      reply(res, 503, {
        success: false,
        error: "ADMIN_SESSION_UNAVAILABLE"
      });
      return true;
    }

    if (!validAdmin(principal)) {
      reply(res, 401, {
        success: false,
        error: "ADMIN_SESSION_INVALID"
      }, pathname === SESSION);
      return true;
    }

    if (pathname === SESSION) {
      reply(res, 200, {
        success: true,
        authenticated: true,
        role: "MASTER_ADMIN"
      });
      return true;
    }

    // Logout requires independent server-side CSRF proof.
    // verifyCsrf must bind the proof to the verified session.
    let csrfValid = false;

    try {
      csrfValid = await verifyCsrf({
        req,
        principal,
        token
      });
    } catch {
      csrfValid = false;
    }

    if (csrfValid !== true) {
      reply(res, 403, {
        success: false,
        error: "CSRF_VERIFICATION_REQUIRED"
      });
      return true;
    }

    let disconnected;

    try {
      disconnected = await service.disconnect(token);
    } catch {
      disconnected = null;
    }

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
    }, true);

    return true;
  };
}

module.exports = Object.freeze({
  SESSION,
  LOGOUT,
  readSessionCookie,
  createCloudAdminCloudSessionHttp
});