"use strict";

const MAX_ORIGINS = 20;

function validateOrigin(value) {
  if (
    typeof value !== "string" ||
    value.length < 8 ||
    value.length > 253 ||
    value.trim() !== value ||
    value === "null" ||
    value.includes("*")
  ) {
    throw new TypeError("INVALID_CORS_ORIGIN");
  }

  let url;

  try {
    url = new URL(value);
  } catch (_) {
    throw new TypeError("INVALID_CORS_ORIGIN");
  }

  const local = (
    url.hostname === "localhost" ||
    url.hostname === "127.0.0.1" ||
    url.hostname === "[::1]"
  );

  const secure = url.protocol === "https:";
  const localHttp = local && url.protocol === "http:";

  if (
    (!secure && !localHttp) ||
    url.origin !== value ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new TypeError("INVALID_CORS_ORIGIN");
  }

  return value;
}

function createUsernameCors(options = {}) {
  const origins = options.origins;

  if (
    !Array.isArray(origins) ||
    origins.length > MAX_ORIGINS
  ) {
    throw new TypeError("INVALID_CORS_ALLOWLIST");
  }

  const allowed = new Set();

  for (const origin of origins) {
    const checked = validateOrigin(origin);

    if (allowed.has(checked)) {
      throw new TypeError("DUPLICATE_CORS_ORIGIN");
    }

    allowed.add(checked);
  }

  function reject(res, status, error) {
    const body = JSON.stringify({
      success: false,
      verified: false,
      available: false,
      error
    });

    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(body),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Vary": "Origin, Access-Control-Request-Method"
    });

    res.end(body);
  }

  // Returns true when it completes/rejects the request.
  // Returns false when the caller should continue.
  function handle(req, res) {
    const headers = req && req.headers;
    const method = req && req.method;
    const origin = headers && headers.origin;

    if (
      !headers ||
      typeof method !== "string" ||
      (origin !== undefined &&
        (typeof origin !== "string" ||
         !allowed.has(origin)))
    ) {
      reject(res, 403, "ORIGIN_NOT_ALLOWED");
      return true;
    }

    if (method === "OPTIONS") {
      if (
        !origin ||
        headers["access-control-request-method"] !== "GET" ||
        headers["access-control-request-headers"]
      ) {
        reject(res, 400, "INVALID_CORS_PREFLIGHT");
        return true;
      }

      res.writeHead(204, {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Max-Age": "300",
        "Cache-Control": "no-store",
        "Vary": "Origin, Access-Control-Request-Method"
      });

      res.end();
      return true;
    }

    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader(
        "Vary",
        "Origin, Access-Control-Request-Method"
      );
    }

    // Native clients can omit Origin. This is not
    // authentication; rate limits still apply.
    return false;
  }

  return Object.freeze({ handle });
}

module.exports = {
  createUsernameCors,
  validateOrigin
};