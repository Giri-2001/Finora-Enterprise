"use strict";

const { isIP } = require("node:net");
const {
  ROUTE,
  validateRegistrationIntentTransport
} = require("./registrationIntentHttpContract");

const MAX_BYTES = 1024;

function send(res, code, body) {
  res.setHeader("Cache-Control", "no-store, no-cache");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.statusCode = code;
  res.end(JSON.stringify(body));
}

function deny(res, code, error) {
  send(res, code, { success: false, error });
}

function socketIp(req) {
  const value = req && req.socket && req.socket.remoteAddress;

  if (typeof value !== "string") return null;

  // Do not use X-Forwarded-For or request JSON.
  const ip = value.startsWith("::ffff:")
    ? value.slice(7)
    : value;

  return isIP(ip) ? ip : null;
}

async function parseBody(req) {
  const parts = [];
  let total = 0;

  try {
    for await (const chunk of req) {
      if (!Buffer.isBuffer(chunk)) {
        return { error: "INVALID_BODY" };
      }

      total += chunk.length;

      if (total > MAX_BYTES) {
        return { error: "BODY_TOO_LARGE" };
      }

      parts.push(chunk);
    }

    const raw = Buffer.concat(parts);

    const decoded = new TextDecoder("utf-8", {
      fatal: true
    }).decode(raw);

    const body = JSON.parse(decoded);

    if (!body ||
        typeof body !== "object" ||
        Array.isArray(body)) {
      return { error: "INVALID_JSON_BODY" };
    }

    return { body, bytes: total };
  } catch {
    return { error: "INVALID_JSON_BODY" };
  }
}

/*
 * Standalone handler. NOT registered with server.js.
 *
 * The eventual public ingress must be configured
 * with authenticated TLS termination and trusted
 * peer/proxy routing before enabling this route.
 *
 * Rate limiting belongs to the injected adapter.
 * Never trust X-Forwarded-For without an independently
 * verified, explicitly configured proxy policy.
 */
function createRegistrationIntentHttpRoute({
  adapter,
  trustedIpResolver = socketIp
} = {}) {
  if (typeof trustedIpResolver !== "function") {
    throw new TypeError("TRUSTED_IP_RESOLVER_REQUIRED");
  }
  if (!adapter || typeof adapter.submit !== "function") {
    throw new TypeError("INTENT_ADAPTER_REQUIRED");
  }

  async function handle(req, res) {
    try {
      if (!req ||
          typeof req.url !== "string" ||
          typeof req.method !== "string") {
        deny(res, 400, "INVALID_REQUEST");
        return;
      }

      if (req.url !== ROUTE) {
        deny(res, 404, "ROUTE_NOT_ALLOWED");
        return;
      }

      if (req.method !== "POST") {
        deny(res, 405, "METHOD_NOT_ALLOWED");
        return;
      }

      const type = req.headers["content-type"];
      const length = req.headers["content-length"];

      if (Array.isArray(type) ||
          Array.isArray(length)) {
        deny(res, 400, "INVALID_REQUEST_HEADERS");
        return;
      }

      if (length !== undefined) {
        if (!/^[0-9]+$/.test(length) ||
            !Number.isSafeInteger(Number(length)) ||
            Number(length) > MAX_BYTES) {
          deny(res, 413, "BODY_TOO_LARGE");
          return;
        }
      }

      const ip = trustedIpResolver(req);

      if (typeof ip !== "string" || !isIP(ip)) {
        deny(res, 400, "INVALID_TRUSTED_IP");
        return;
      }

      const parsed = await parseBody(req);

      if (parsed.error) {
        deny(
          res,
          parsed.error === "BODY_TOO_LARGE" ? 413 : 400,
          parsed.error
        );
        return;
      }

      if (length !== undefined &&
          Number(length) !== parsed.bytes) {
        deny(res, 400, "BODY_LENGTH_MISMATCH");
        return;
      }

      const transport = validateRegistrationIntentTransport({
        method: req.method,
        requestTarget: req.url,
        contentType: type,
        bodyBytes: parsed.bytes
      });

      if (!transport.ok) {
        deny(res, 400, transport.error);
        return;
      }

      const result = await adapter.submit({
        method: req.method,
        requestTarget: req.url,
        contentType: type,
        bodyBytes: parsed.bytes,
        body: parsed.body,
        trustedIp: ip
      });

      if (!result ||
          ![201, 400, 429, 503].includes(result.statusCode) ||
          !result.body ||
          typeof result.body.success !== "boolean" ||
          (result.statusCode === 201 &&
           (result.body.success !== true ||
            result.body.status !== "CREATED"))) {
        deny(res, 503, "REGISTRATION_INTENT_UNAVAILABLE");
        return;
      }

      send(res, result.statusCode, result.body);
    } catch {
      if (!res.headersSent) {
        deny(res, 503, "REGISTRATION_INTENT_UNAVAILABLE");
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  }

  return Object.freeze({ handle });
}

module.exports = Object.freeze({
  createRegistrationIntentHttpRoute
});