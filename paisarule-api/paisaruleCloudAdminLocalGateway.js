"use strict";

// PAISARULE R58-G29-R9-D27
// Localhost gateway composition only.
// No HTTP listener and no production server registration.

const {
  createCloudAdminLocalLoginHttp
} = require("./paisaruleCloudAdminLocalLoginHttp");

const {
  createCloudAdminLocalSessionHttp
} = require("./paisaruleCloudAdminLocalSessionHttp");

const {
  createCloudAdminLocalBusinessDirectoryHttp
} = require("./paisaruleCloudAdminLocalBusinessDirectoryHttp");
const ROUTES = Object.freeze({
  "/admin/local/v1/login/otp/send": "POST",
  "/admin/local/v1/login/otp/verify": "POST",
  "/admin/local/v1/session": "GET",
  "/admin/local/v1/logout": "POST",
  "/admin/local/v1/businesses": "GET"
});

function localRequest(req) {
  const peer = req.socket?.remoteAddress;
  const host = req.headers?.host || "";

  return (
    peer === "127.0.0.1" ||
    peer === "::1" ||
    peer === "::ffff:127.0.0.1"
  ) && /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host);
}

function respond(res, status, error) {
  const data = JSON.stringify({
    success: false,
    error
  });

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });

  res.end(data);
}

function createCloudAdminLocalGateway(options = {}) {
  const enabled = options.enabled === true;

  if (!enabled) {
    return async function disabled(req, res, pathname) {
      if (!Object.hasOwn(ROUTES, pathname)) {
        return false;
      }

      respond(res, 503, "LOCAL_GATEWAY_DISABLED");
      return true;
    };
  }

  if (process.env.RAILWAY_PROJECT_ID) {
    throw Error("RAILWAY_ENVIRONMENT_DENIED");
  }

  const origins = options.allowedOrigins;

  if (!Array.isArray(origins) ||
      origins.length === 0 ||
      origins.some(origin =>
        typeof origin !== "string" ||
        !/^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/.test(origin)
      )) {
    throw Error("TRUSTED_LOCAL_ORIGINS_REQUIRED");
  }

  const loginHandler = createCloudAdminLocalLoginHttp({
    enabled: true,
    flow: options.flow,
    allowedOrigins: origins
  });

  const sessionHandler = createCloudAdminLocalSessionHttp({
    enabled: true,
    service: options.sessionService,
    allowedOrigins: origins
  });

  // Explicitly optional. Runtime currently provides no directory source.
  const businessHandler = options.businessDirectoryReads
    ? createCloudAdminLocalBusinessDirectoryHttp({
        sessionService: options.sessionService,
        businessDirectoryReads: options.businessDirectoryReads
      })
    : null;
  return async function handle(req, res, pathname) {
    if (!Object.hasOwn(ROUTES, pathname)) {
      return false;
    }

    if (!localRequest(req)) {
      respond(res, 403, "LOCALHOST_REQUIRED");
      return true;
    }

    const origin = req.headers?.origin;

    if (typeof origin !== "string" ||
        !origins.includes(origin)) {
      respond(res, 403, "ORIGIN_NOT_ALLOWED");
      return true;
    }

    // The existing HTTP adapters own authentication.
    // This gateway only adds browser CORS routing.
    const originalWriteHead = res.writeHead.bind(res);

    res.writeHead = function(status, headers = {}) {
      return originalWriteHead(status, {
        ...headers,
        "Access-Control-Allow-Origin": origin,
        "Vary": "Origin"
      });
    };

    if (req.method === "OPTIONS") {
      const method =
        req.headers?.["access-control-request-method"];

      const requestedHeaders =
        req.headers?.["access-control-request-headers"] || "";

      const headers = requestedHeaders
        .split(",")
        .map(value => value.trim().toLowerCase())
        .filter(Boolean);

      const allowedHeaders = new Set([
        "content-type",
        "authorization"
      ]);

      if (method !== ROUTES[pathname] ||
          headers.some(value => !allowedHeaders.has(value))) {
        respond(res, 403, "PREFLIGHT_NOT_ALLOWED");
        return true;
      }

      res.writeHead(204, {
        "Access-Control-Allow-Methods": ROUTES[pathname],
        "Access-Control-Allow-Headers":
          "Content-Type, Authorization",
        "Access-Control-Max-Age": "0",
        "Cache-Control": "no-store"
      });

      res.end();
      return true;
    }

    if (pathname.startsWith("/admin/local/v1/login/")) {
      return loginHandler(req, res, pathname);
    }

    if (pathname === "/admin/local/v1/businesses") {
      if (!businessHandler) {
        respond(res, 503, "DIRECTORY_NOT_CONFIGURED");
        return true;
      }
      return businessHandler(req, res, pathname);
    }

    return sessionHandler(req, res, pathname);
  };
}

module.exports = Object.freeze({
  createCloudAdminLocalGateway
});