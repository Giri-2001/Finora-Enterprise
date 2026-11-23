"use strict";

// PAISARULE D100
// Isolated Cloud OTP -> HttpOnly Cookie adapter.
// No server listener or production route registration.

const { createCloudAdminCookieIssuer } =
  require("./paisaruleCloudAdminCookieIssuer");

const PATH = "/admin/cloud/v1/login/otp/verify";
const HOST = "durgiri.admin.paisarule.com";
const ORIGIN = "https://" + HOST;

const HEX64 = /^[a-f0-9]{64}$/;
const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function reply(res, status, error, success = false) {
  const body = JSON.stringify(
    success
      ? { success: true, authenticated: true }
      : { success: false, error }
  );

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "Pragma": "no-cache",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(body);
}

async function readJson(req) {
  let text = "";

  for await (const chunk of req) {
    text += chunk.toString("utf8");

    if (Buffer.byteLength(text) > 8192) {
      throw Error("REQUEST_TOO_LARGE");
    }
  }

  const input = JSON.parse(text);

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw Error("INVALID_JSON");
  }

  const keys = Object.keys(input).sort();

  if (
    keys.join(",") !== "challengeId,otp,pin" ||
    typeof input.pin !== "string" ||
    input.pin.length < 1 ||
    input.pin.length > 128 ||
    typeof input.otp !== "string" ||
    !/^[0-9]{6}$/.test(input.otp) ||
    typeof input.challengeId !== "string" ||
    !UUID.test(input.challengeId)
  ) {
    throw Error("INVALID_LOGIN_INPUT");
  }

  return input;
}

function createCloudAdminOtpCookieHttp(options = {}) {
  if (options.enabled !== true) {
    return async function disabled(req, res, pathname) {
      if (pathname !== PATH) return false;

      reply(res, 503, "CLOUD_ADMIN_LOGIN_DISABLED");
      return true;
    };
  }

  const flow = options.flow;
  const service = options.sessionService;
  const verifyAccess = options.verifyAccess;
  const verifyCsrf = options.verifyCsrf;
  const rateLimit = options.rateLimit;

  if (
    !flow ||
    typeof flow.verifyAndLogin !== "function" ||
    !service ||
    typeof service.verifySession !== "function" ||
    typeof service.disconnect !== "function" ||
    typeof verifyAccess !== "function" ||
    typeof verifyCsrf !== "function" ||
    typeof rateLimit !== "function"
  ) {
    throw Error("CLOUD_LOGIN_DEPENDENCIES_REQUIRED");
  }

  const issuer = createCloudAdminCookieIssuer({
    enabled: true,
    sessionService: service,
    verifyAccess
  });

  return async function handle(req, res, pathname) {
    if (pathname !== PATH) return false;

    if (
      req.url !== PATH ||
      req.headers?.host !== HOST ||
      req.headers?.origin !== ORIGIN ||
      req.headers?.["sec-fetch-site"] !== "same-origin"
    ) {
      reply(res, 403, "CLOUD_REQUEST_DENIED");
      return true;
    }

    if (req.method !== "POST") {
      reply(res, 405, "METHOD_NOT_ALLOWED");
      return true;
    }

    if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
      req.headers?.["content-type"] || ""
    )) {
      reply(res, 415, "JSON_REQUIRED");
      return true;
    }

    // These callbacks must be server-authoritative.
    // Missing, failing or throwing proof denies login.
    let authorized = false;

    try {
      authorized =
        (await verifyAccess(req)) === true &&
        (await verifyCsrf(req)) === true &&
        (await rateLimit(req)) === true;
    } catch {
      authorized = false;
    }

    if (!authorized) {
      reply(res, 403, "ADMIN_SECURITY_CHECK_FAILED");
      return true;
    }

    let input;

    try {
      input = await readJson(req);
    } catch {
      reply(res, 400, "INVALID_LOGIN_INPUT");
      return true;
    }

    let result;

    try {
      result = await flow.verifyAndLogin({
        pin: input.pin,
        otp: input.otp,
        challengeId: input.challengeId
      });
    } catch {
      reply(res, 401, "ADMIN_AUTH_DENIED");
      return true;
    }

    if (
      !result ||
      result.success !== true ||
      typeof result.token !== "string" ||
      !HEX64.test(result.token) ||
      typeof result.sessionId !== "string" ||
      !UUID.test(result.sessionId) ||
      !Number.isFinite(Date.parse(result.expiresAt)) ||
      Date.parse(result.expiresAt) <= Date.now()
    ) {
      reply(res, 401, "ADMIN_AUTH_DENIED");
      return true;
    }

    let issued;

    try {
      issued = await issuer.issue(req, res, result.token);
    } catch {
      issued = null;
    }

    if (!issued || issued.success !== true) {
      // Do not leave an issued session usable after
      // cookie verification failure.
      try {
        await service.disconnect(result.token);
      } catch {
        // Failure remains denied.
      }

      reply(res, 503, "ADMIN_SESSION_ISSUANCE_FAILED");
      return true;
    }

    // The token is deliberately absent from JSON.
    reply(res, 200, null, true);
    return true;
  };
}

module.exports = Object.freeze({
  PATH,
  createCloudAdminOtpCookieHttp
});