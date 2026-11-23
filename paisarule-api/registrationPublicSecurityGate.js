"use strict";

const API_HOST = "api.paisarule.com";
const WEBSITE_ORIGIN = "https://paisarule.com";

const ROUTES = Object.freeze([
  "/registration/intents",
  "/registration/otp/send",
  "/registration/otp/verify",
  "/registration/applications/submit"
]);

function reply(res, code, error) {
  if (res.writableEnded) return;

  const body = JSON.stringify({
    success: false,
    error
  });

  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Length": Buffer.byteLength(body)
  });

  res.end(body);
}

function createRegistrationPublicSecurityGate({
  handlers,
  enabled = false
} = {}) {
  if (!handlers || typeof handlers !== "object") {
    throw new TypeError("REGISTRATION_HANDLERS_REQUIRED");
  }

  for (const path of ROUTES) {
    if (!handlers[path] ||
        typeof handlers[path].handle !== "function") {
      throw new TypeError("REGISTRATION_ROUTE_MISSING");
    }
  }

  async function handle(req, res, pathname) {
    if (!ROUTES.includes(pathname)) {
      return false;
    }

    if (enabled !== true) {
      reply(res, 503, "REGISTRATION_NOT_ENABLED");
      return true;
    }

    const headers = req.headers || {};

    if (
      headers.host !== API_HOST ||
      headers.origin !== WEBSITE_ORIGIN
    ) {
      reply(res, 403, "REGISTRATION_ORIGIN_DENIED");
      return true;
    }

    // Public browser CORS: exact approved website only.
    // Origin checks do not replace OTP or rate-limit security.
    res.setHeader("Access-Control-Allow-Origin", WEBSITE_ORIGIN);
    res.setHeader("Vary", "Origin");

    if (req.url !== pathname) {
      reply(res, 400, "INVALID_REQUEST_TARGET");
      return true;
    }

    if (req.method === "OPTIONS") {
      const requestedMethod =
        headers["access-control-request-method"];

      const requestedHeaders =
        headers["access-control-request-headers"];

      if (
        requestedMethod !== "POST" ||
        typeof requestedHeaders !== "string" ||
        !["content-type", "authorization,content-type"].includes(requestedHeaders.split(",").map(value => value.trim().toLowerCase()).sort().join(","))
      ) {
        reply(res, 403, "INVALID_PREFLIGHT");
        return true;
      }

      res.writeHead(204, {
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Max-Age": "600",
        "Cache-Control": "no-store"
      });

      res.end();
      return true;
    }

    if (req.method !== "POST") {
      reply(res, 405, "METHOD_NOT_ALLOWED");
      return true;
    }

    if (req.url !== pathname) {
      reply(res, 400, "INVALID_REQUEST_TARGET");
      return true;
    }

    const contentType = headers["content-type"];

    if (
      typeof contentType !== "string" ||
      !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
        contentType
      )
    ) {
      reply(res, 415, "JSON_CONTENT_TYPE_REQUIRED");
      return true;
    }

    try {
      const route = handlers[pathname];
      const handled = await route.handle(req, res);

      if (handled !== true && !res.writableEnded) {
        reply(res, 503, "REGISTRATION_ROUTE_UNAVAILABLE");
      }
    } catch {
      reply(res, 503, "REGISTRATION_ROUTE_UNAVAILABLE");
    }

    return true;
  }

  return Object.freeze({ handle });
}

module.exports = {
  ROUTES,
  createRegistrationPublicSecurityGate
};