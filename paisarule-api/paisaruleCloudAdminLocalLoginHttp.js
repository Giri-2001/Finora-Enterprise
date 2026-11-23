"use strict";

// PAISARULE R58-G29-R9-D21
// Localhost-only Admin Login HTTP adapter.
// No listener, no production route activation.

const SEND = "/admin/local/v1/login/otp/send";
const VERIFY = "/admin/local/v1/login/otp/verify";

const PIN = /^[0-9]{10}$/;
const OTP = /^[0-9]{6}$/;
const UUID =
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function reply(res, status, body) {
  const data = JSON.stringify(body);

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
    "Cache-Control": "no-store",
    "Pragma": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY"
  });

  res.end(data);
}

function localPeer(req) {
  const address = req.socket?.remoteAddress;

  return address === "127.0.0.1" ||
    address === "::1" ||
    address === "::ffff:127.0.0.1";
}

function localHost(req) {
  const host = req.headers?.host || "";

  return /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host);
}

async function parseBody(req) {
  let bytes = 0;
  const chunks = [];

  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk);

    bytes += buffer.length;

    if (bytes > 1024) {
      throw Error("BODY_TOO_LARGE");
    }

    chunks.push(buffer);
  }

  if (bytes === 0) {
    throw Error("EMPTY_BODY");
  }

  const input = JSON.parse(
    Buffer.concat(chunks).toString("utf8")
  );

  if (!input ||
      typeof input !== "object" ||
      Array.isArray(input)) {
    throw Error("INVALID_BODY");
  }

  return input;
}

function createCloudAdminLocalLoginHttp(options = {}) {
  const enabled = options.enabled === true;
  const flow = options.flow;
  const allowedOrigins = options.allowedOrigins;

  if (enabled) {
    if (!flow ||
        typeof flow.sendOtp !== "function" ||
        typeof flow.verifyAndLogin !== "function" ||
        !Array.isArray(allowedOrigins) ||
        allowedOrigins.length === 0 ||
        allowedOrigins.some(value =>
          typeof value !== "string" ||
          !/^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/.test(value)
        )) {
      throw Error("LOCAL_HTTP_CONFIGURATION_INVALID");
    }

    if (process.env.RAILWAY_PROJECT_ID) {
      throw Error("RAILWAY_ENVIRONMENT_DENIED");
    }
  }

  return async function handle(req, res, pathname) {
    if (pathname !== SEND && pathname !== VERIFY) {
      return false;
    }

    if (!enabled) {
      reply(res, 503, {
        success: false,
        error: "LOCAL_LOGIN_DISABLED"
      });
      return true;
    }

    if (!localPeer(req) || !localHost(req)) {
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

    if (req.method !== "POST") {
      reply(res, 405, {
        success: false,
        error: "METHOD_NOT_ALLOWED"
      });
      return true;
    }

    const type = req.headers?.["content-type"] || "";

    if (!/^application\/json(?:\s*;|$)/i.test(type)) {
      reply(res, 415, {
        success: false,
        error: "JSON_REQUIRED"
      });
      return true;
    }

    try {
      const input = await parseBody(req);

      if (!PIN.test(input.pin || "")) {
        reply(res, 400, {
          success: false,
          error: "INVALID_LOGIN_INPUT"
        });
        return true;
      }

      if (pathname === SEND) {
        const outcome = await flow.sendOtp({
          pin: input.pin
        });

        if (!outcome ||
            outcome.success !== true ||
            !UUID.test(outcome.challengeId || "")) {
          reply(res, 401, {
            success: false,
            error: "ADMIN_AUTH_DENIED"
          });
          return true;
        }

        reply(res, 200, {
          success: true,
          challengeId: outcome.challengeId
        });

        return true;
      }

      if (!OTP.test(input.otp || "") ||
          !UUID.test(input.challengeId || "")) {
        reply(res, 400, {
          success: false,
          error: "INVALID_LOGIN_INPUT"
        });
        return true;
      }

      const result = await flow.verifyAndLogin({
        pin: input.pin,
        otp: input.otp,
        challengeId: input.challengeId
      });

      if (!result ||
          result.success !== true ||
          !/^[0-9a-f]{64}$/.test(result.token || "") ||
          typeof result.sessionId !== "string" ||
          !Number.isFinite(
            new Date(result.expiresAt).getTime()
          )) {
        reply(res, 401, {
          success: false,
          error: "ADMIN_AUTH_DENIED"
        });
        return true;
      }

      reply(res, 200, {
        success: true,
        token: result.token,
        sessionId: result.sessionId,
        expiresAt: result.expiresAt
      });

      return true;
    }
    catch {
      reply(res, 400, {
        success: false,
        error: "INVALID_OR_UNAVAILABLE_REQUEST"
      });

      return true;
    }
  };
}

module.exports = {
  createCloudAdminLocalLoginHttp
};