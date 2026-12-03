"use strict";

// PAISARULE C5-T2-R13-J5-F2-R12
//
// Owner password setup HTTP handler.
// Internal factory only: NOT mounted in server.js.
//
// No database pool or public listener is created here.
// No credentials, tokens or passwords may be logged.
//
// Before live integration a trusted server must supply:
// - isolated PostgreSQL activation repository
// - per-IP AND per-account/token rate limiting
// - configured exact allowed Origin
// - verified deployment activation readiness
//
// A secure one-time token is the authorization
// credential for this particular action.
//
// Deployment and delivery remain DISABLED by default.

const ROUTE = "/registration/owner/setup-password";
const MAX_BODY_BYTES = 1024;



const TOKEN = /^[A-Za-z0-9_-]{43}$/;

function respond(res, code, value) {
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Pragma": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer"
  });

  res.end(JSON.stringify(value));
}

function failure(res, code = 400) {
  respond(res, code, {
    success: false,
    error: "PASSWORD_SETUP_UNAVAILABLE_OR_INVALID"
  });
}

function createOwnerPasswordSetupProductionRoute({
  enabled = false,
  activationReady = false,
  allowedOrigin,
  pool,
  rateLimit,
  // PAISARULE_OWNER_SETUP_E4A
  localDevelopment = false,
  tokenRateLimit,
  activate
} = {}) {
  if (
    !pool ||
    typeof pool.connect !== "function"
  ) {
    throw new Error("DATABASE_POOL_REQUIRED");
  }

  if (localDevelopment !== false) {
    throw new Error("PRODUCTION_ROUTE_LOCAL_MODE_DENIED");
  }

  if (typeof tokenRateLimit !== "function") {
    throw new Error("TRUSTED_TOKEN_RATE_LIMITER_REQUIRED");
  }

  if (typeof rateLimit !== "function") {
    throw new Error("TRUSTED_RATE_LIMITER_REQUIRED");
  }

  if (typeof activate !== "function") {
    throw new Error("ACTIVATION_REPOSITORY_REQUIRED");
  }

  // PAISARULE_OWNER_SETUP_E4A
  // HTTP origins are allowed ONLY in explicit local mode.
  // Existing HTTPS callers retain their original policy.
  const exactLocalOrigins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173"
  ];

  if (
    localDevelopment === true
      ? (
          !exactLocalOrigins.includes(allowedOrigin) ||
          typeof tokenRateLimit !== "function"
        )
      : (
          typeof allowedOrigin !== "string" ||
          !/^https:\/\/[a-z0-9.-]+$/i.test(allowedOrigin)
        )
  ) {
    throw new Error("OWNER_SETUP_ORIGIN_OR_LIMITER_INVALID");
  }

  return async function handle(req, res) {
    if (req.url !== ROUTE) {
      return failure(res, 404);
    }

    if (req.method !== "POST") {
      return failure(res, 405);
    }

    // A source-only module remains disabled
    // until the trusted server explicitly enables it.
    if (enabled !== true || activationReady !== true) {
      return failure(res, 503);
    }

    // Require browser calls from the configured
    // first-party origin. Do not accept wildcard origin.
    if (
      !req.headers ||
      req.headers.origin !== allowedOrigin
    ) {
      return failure(res, 403);
    }

    if (
      typeof req.headers["content-type"] !== "string" ||
      req.headers["content-type"].toLowerCase() !==
        "application/json"
    ) {
      return failure(res, 415);
    }

    // Trusted rate limiter must check the request
    // before its sensitive body is consumed.
    // Server integration must implement its own
    // per-account/token attempt controls as well.
    let allowed = false;

    try {
      allowed = await rateLimit(req);
    } catch {
      return failure(res, 503);
    }

    if (allowed !== true) {
      return failure(res, 429);
    }

    const lengthHeader = req.headers["content-length"];

    if (lengthHeader !== undefined) {
      if (
        !/^(0|[1-9][0-9]*)$/.test(lengthHeader) ||
        Number(lengthHeader) > MAX_BODY_BYTES
      ) {
        return failure(res, 413);
      }
    }

    let size = 0;
    const chunks = [];

    try {
      for await (const chunk of req) {
        size += chunk.length;

        if (size > MAX_BODY_BYTES) {
          return failure(res, 413);
        }

        chunks.push(chunk);
      }
    } catch {
      return failure(res);
    }

    let body;

    try {
      const decoder = new TextDecoder("utf-8", {
        fatal: true
      });

      body = JSON.parse(
        decoder.decode(Buffer.concat(chunks))
      );
    } catch {
      return failure(res);
    }

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {
      return failure(res);
    }

    const keys = Object.keys(body).sort();

    if (
      keys.length !== 3 ||
      keys[0] !== "confirmPassword" ||
      keys[1] !== "password" ||
      keys[2] !== "token"
    ) {
      return failure(res);
    }

    if (
      typeof body.token !== "string" ||
      !TOKEN.test(body.token) ||
      typeof body.password !== "string" ||
      typeof body.confirmPassword !== "string" ||
      body.password !== body.confirmPassword
    ) {
      return failure(res);
    }

    // PAISARULE_OWNER_SETUP_E4A
    // Production must enforce the per-token
    // attempt limit BEFORE database activation.
    {
      let tokenAllowed = false;

      try {
        tokenAllowed = await tokenRateLimit(body.token);
      } catch {
        return failure(res, 503);
      }

      if (tokenAllowed !== true) {
        return failure(res, 429);
      }
    }

    // Never perform a preflight token lookup here.
    // The repository must verify and consume the
    // invitation in the same DB transaction.
    let result;

    try {
      result = await activate({
        pool,
        token: body.token,
        password: body.password
      });
    } catch {
      // Hide password validation and SQL details.
      return failure(res);
    }

    if (
      !result ||
      result.success !== true ||
      result.status !== "OWNER_ACTIVATED"
    ) {
      return failure(res);
    }

    return respond(res, 200, {
      success: true,
      status: "PASSWORD_SETUP_COMPLETE"
    });
  };
}

module.exports = Object.freeze({
  ROUTE,
  MAX_BODY_BYTES,
  createOwnerPasswordSetupProductionRoute
});