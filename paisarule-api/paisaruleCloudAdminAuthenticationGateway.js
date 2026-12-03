"use strict";

/*
 * PAISARULE D110
 * Cloud Admin Authentication Gateway Composition.
 *
 * No HTTP listener.
 * No production route registration.
 * Disabled unless explicitly configured.
 *
 * Production server must provide:
 * - Real trusted MFA flow
 * - Server-authoritative session service
 * - Session-bound CSRF verification
 * - Distributed authentication rate limiting
 * - Cloudflare Access team, AUD and authorized email
 */

const {
  createCloudAdminAccessIntegration
} = require("./paisaruleCloudAdminAccessIntegration");

const {
  PATH: OTP_VERIFY,
  createCloudAdminOtpCookieHttp
} = require("./paisaruleCloudAdminOtpCookieHttp");

const {
  createCloudAdminProtectedSessionGateway
} = require("./paisaruleCloudAdminProtectedSessionGateway");

const {
  SESSION,
  LOGOUT
} = require("./paisaruleCloudAdminCloudSessionHttp");

const {
  createCloudAdminCsrfService
} = require("./paisaruleCloudAdminCsrfService");

const {
  PATH: CSRF_PATH,
  createCloudAdminCsrfHttp
} = require("./paisaruleCloudAdminCsrfHttp");

const OTP_SEND = "/admin/cloud/v1/login/otp/send";
const ADMIN_HOST = "durgiri-admin.paisarule.com";
const ADMIN_ORIGIN = "https://" + ADMIN_HOST;

const ROUTES = Object.freeze([
  CSRF_PATH,
  OTP_SEND,
  OTP_VERIFY,
  SESSION,
  LOGOUT
]);

function disabledReply(res) {
  const body = JSON.stringify({
    success: false,
    error: "CLOUD_ADMIN_AUTH_DISABLED"
  });

  res.writeHead(503, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store"
  });

  res.end(body);
}

function createCloudAdminAuthenticationGateway(options = {}) {
  if (options.enabled !== true) {
    return async function disabled(req, res, pathname) {
      if (!ROUTES.includes(pathname)) return false;
      disabledReply(res);
      return true;
    };
  }

  const {
    teamName,
    audience,
    allowedEmail,
    fetchImpl,
    flow,
    sessionService,
    csrfSecret,
    rateLimit
  } = options;

  if (
    !flow ||
    typeof flow.verifyAndLogin !== "function" ||
    typeof flow.sendOtp !== "function" ||
    !sessionService ||
    typeof sessionService.verifySession !== "function" ||
    typeof sessionService.disconnect !== "function" ||
    !Buffer.isBuffer(csrfSecret) ||
    csrfSecret.length < 32 ||
    typeof rateLimit !== "function"
  ) {
    throw Error("CLOUD_AUTH_DEPENDENCIES_REQUIRED");
  }

  const access = createCloudAdminAccessIntegration({
    enabled: true,
    teamName,
    audience,
    allowedEmail,
    fetchImpl
  });

  const csrfService = createCloudAdminCsrfService({
    enabled: true,
    secret: csrfSecret,
    verifyAccess: access.verifyAccess,
    sessionService
  });

  const verifyCsrf = req => csrfService.verifyCsrf(req);

  // D246: reuse the same trusted Cloud Admin services.
  // No additional public routes are registered.
  const registrationAuth =
    require("./registrationCloudAdminAuthIntegration")
      .createRegistrationCloudAdminAuthIntegration({
        verifyAccess: access.verifyAccess,
        sessionService,
        csrfService
      });

  const csrfHandler = createCloudAdminCsrfHttp({
    enabled: true,
    csrfService
  });

  const loginHandler = createCloudAdminOtpCookieHttp({
    enabled: true,
    flow,
    sessionService,
    verifyAccess: access.verifyAccess,
    verifyCsrf,
    rateLimit
  });

  async function sendOtpHandler(req, res) {
    function reply(status, payload) {
      const body = JSON.stringify(payload);
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(body),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
      });
      res.end(body);
      return true;
    }

    if (
      req.url !== OTP_SEND ||
      req.headers?.host !== ADMIN_HOST ||
      req.headers?.origin !== ADMIN_ORIGIN ||
      req.headers?.["sec-fetch-site"] !== "same-origin"
    ) {
      return reply(403, {
        success: false,
        error: "CLOUD_REQUEST_DENIED"
      });
    }

    if (req.method !== "POST") {
      return reply(405, {
        success: false,
        error: "METHOD_NOT_ALLOWED"
      });
    }

    if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
      req.headers?.["content-type"] || ""
    )) {
      return reply(415, {
        success: false,
        error: "JSON_REQUIRED"
      });
    }

    let allowed = false;

    try {
      allowed =
        (await access.verifyAccess(req)) === true &&
        (await verifyCsrf(req)) === true &&
        (await rateLimit(req)) === true;
    } catch {
      allowed = false;
    }

    if (!allowed) {
      return reply(403, {
        success: false,
        error: "ADMIN_SECURITY_CHECK_FAILED"
      });
    }

    let input;

    try {
      const chunks = [];
      let total = 0;

      for await (const chunk of req) {
        total += Buffer.byteLength(chunk);

        if (total > 8192) {
          throw Error("BODY_TOO_LARGE");
        }

        chunks.push(Buffer.from(chunk));
      }

      input = JSON.parse(
        Buffer.concat(chunks).toString("utf8")
      );

      if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).length !== 1 ||
        typeof input.pin !== "string" ||
        input.pin.length < 1 ||
        input.pin.length > 128
      ) {
        throw Error("INVALID_INPUT");
      }
    } catch {
      return reply(400, {
        success: false,
        error: "INVALID_LOGIN_INPUT"
      });
    }

    try {
      const result = await flow.sendOtp({
        pin: input.pin
      });

      if (
        !result ||
        result.success !== true ||
        typeof result.challengeId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          result.challengeId
        )
      ) {
        return reply(401, {
          success: false,
          error: "ADMIN_AUTH_DENIED"
        });
      }

      return reply(200, {
        success: true,
        challengeId: result.challengeId
      });
    } catch {
      return reply(503, {
        success: false,
        error: "OTP_SERVICE_UNAVAILABLE"
      });
    }
  }

  const sessionHandler =
    createCloudAdminProtectedSessionGateway({
      enabled: true,
      verifyAccess: access.verifyAccess,
      sessionService,
      verifyCsrf
    });

  const handle = async function handle(req, res, pathname) {
    if (pathname === CSRF_PATH) {
      return csrfHandler(req, res, pathname);
    }

    if (pathname === OTP_SEND) {
      return sendOtpHandler(req, res);
    }

    if (pathname === OTP_VERIFY) {
      return loginHandler(req, res, pathname);
    }

    if (pathname === SESSION || pathname === LOGOUT) {
      return sessionHandler(req, res, pathname);
    }

    return false;
  };

  // Internal-only dependency sharing.
  Object.defineProperty(handle, "registrationAuth", {
    value: registrationAuth,
    enumerable: false,
    writable: false,
    configurable: false
  });

  return handle;
}

module.exports = Object.freeze({
  ROUTES,
  createCloudAdminAuthenticationGateway
});