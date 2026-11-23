"use strict";

// PAISARULE_C_ADMIN_R16
// Device-independent Login / Disconnect HTTP transport.
// No listener is registered. Disabled by default.
// HTTPS, trusted browser origins and verified MFA issuance
// must be configured before production activation.

const LOGIN = "/admin/v1/auth/login";
const DISCONNECT = "/admin/v1/auth/disconnect";
const MAX_BODY = 5120;
const BEARER = /^Bearer ([0-9a-f]{64})$/;

function send(res, status, data) {
  const body = JSON.stringify(data);

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "Pragma": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY"
  });

  res.end(body);
}

async function readJson(req) {
  let size = 0;
  const chunks = [];

  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk);

    size += bytes.length;

    if (size > MAX_BODY) {
      const error = new Error("BODY_TOO_LARGE");
      error.status = 413;
      throw error;
    }

    chunks.push(bytes);
  }

  if (size === 0) {
    const error = new Error("EMPTY_BODY");
    error.status = 400;
    throw error;
  }

  try {
    return JSON.parse(
      Buffer.concat(chunks).toString("utf8")
    );
  } catch {
    const error = new Error("INVALID_JSON");
    error.status = 400;
    throw error;
  }
}

function createCloudAdminAuthHttp(options = {}) {
  const enabled = options.enabled === true;
  const service = options.service || null;

  // This is an explicit server configuration requirement,
  // not a request-controlled authentication flag.
  if (
    enabled &&
    (
      !service ||
      typeof service.login !== "function" ||
      typeof service.disconnect !== "function"
    )
  ) {
    throw new Error("CLOUD_ADMIN_LOGIN_SERVICE_REQUIRED");
  }

  return async function handle(req, res, pathname) {
    if (pathname !== LOGIN && pathname !== DISCONNECT) {
      return false;
    }

    if (!enabled) {
      send(res, 503, {
        success: false,
        error: "CLOUD_ADMIN_AUTH_NOT_ACTIVATED"
      });
      return true;
    }

    if (req.method !== "POST") {
      send(res, 405, {
        success: false,
        error: "METHOD_NOT_ALLOWED"
      });
      return true;
    }

    // Reject browser requests until an explicit trusted-origin
    // policy is configured. Native clients have no Origin header.
    // This is a transport policy, not proof of device identity.
    const origin = req.headers?.origin;

    if (origin !== undefined) {
      const trusted = options.allowedOrigins;

      if (
        !Array.isArray(trusted) ||
        !trusted.includes(origin)
      ) {
        send(res, 403, {
          success: false,
          error: "ADMIN_ORIGIN_NOT_ALLOWED"
        });
        return true;
      }
    }

    try {
      if (pathname === LOGIN) {
        const type = req.headers?.["content-type"] || "";

        if (!/^application\/json(?:\s*;|$)/i.test(type)) {
          send(res, 415, {
            success: false,
            error: "JSON_CONTENT_TYPE_REQUIRED"
          });
          return true;
        }

        const input = await readJson(req);

        if (
          !input ||
          typeof input !== "object" ||
          Array.isArray(input) ||
          !/^[0-9]{10}$/.test(input.pin || "") ||
          !/^[0-9a-f]{64}$/.test(input.identityProof || "")
        ) {
          send(res, 400, {
            success: false,
            error: "INVALID_ADMIN_LOGIN_REQUEST"
          });
          return true;
        }

        const result = await service.login({
          pin: input.pin,
          identityProof: input.identityProof
        });

        if (
          !result ||
          typeof result.success !== "boolean"
        ) {
          throw new Error("INVALID_LOGIN_SERVICE_RESULT");
        }

        if (!result.success) {
          send(res, 401, {
            success: false,
            error: "ADMIN_AUTH_DENIED"
          });
          return true;
        }

        if (
          !/^[0-9a-f]{64}$/.test(result.token || "") ||
          typeof result.sessionId !== "string" ||
          !Number.isFinite(
            new Date(result.expiresAt).getTime()
          )
        ) {
          throw new Error("INVALID_LOGIN_SESSION_RESULT");
        }

        send(res, 200, {
          success: true,
          token: result.token,
          sessionId: result.sessionId,
          expiresAt: result.expiresAt
        });

        return true;
      }

      const authorization =
        req.headers?.authorization || "";

      const match = BEARER.exec(authorization);

      if (!match) {
        send(res, 401, {
          success: false,
          error: "ADMIN_SESSION_REQUIRED"
        });
        return true;
      }

      const result = await service.disconnect(match[1]);

      if (!result || result.success !== true) {
        send(res, 503, {
          success: false,
          error: "ADMIN_DISCONNECT_UNCONFIRMED"
        });
        return true;
      }

      send(res, 200, { success: true });
      return true;

    } catch (error) {
      const status = error && error.status === 413
        ? 413
        : error && error.status === 400
          ? 400
          : 503;

      send(res, status, {
        success: false,
        error: status === 413
          ? "REQUEST_TOO_LARGE"
          : status === 400
            ? "INVALID_REQUEST_BODY"
            : "CLOUD_ADMIN_AUTH_UNAVAILABLE"
      });

      return true;
    }
  };
}

module.exports = {
  createCloudAdminAuthHttp
};