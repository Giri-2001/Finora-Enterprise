"use strict";

const {
  ROUTE,
  validateRegistrationSubmitTransport
} = require("./registrationSubmitHttpContract");

const MAX_BYTES = 8192;

function send(res, status, body) {
  const data = JSON.stringify(body);

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });

  res.end(data);
}

function deny(res, status, code) {
  send(res, status, {
    success: false,
    error: code
  });
}

function uniqueHeader(req, name) {
  if (!Array.isArray(req.rawHeaders) ||
      req.rawHeaders.length % 2 !== 0 ||
      !req.headers) {
    return null;
  }

  let count = 0;
  let rawValue = null;

  for (let index = 0; index < req.rawHeaders.length; index += 2) {
    const key = req.rawHeaders[index];
    const value = req.rawHeaders[index + 1];

    if (typeof key !== "string" ||
        typeof value !== "string") {
      return null;
    }

    if (key.toLowerCase() === name) {
      count++;
      rawValue = value;
    }
  }

  if (count !== 1) return null;

  const normalized = req.headers[name];

  if (typeof normalized !== "string" ||
      normalized !== rawValue) {
    return null;
  }

  return normalized;
}

function headerCount(req, name) {
  if (!Array.isArray(req.rawHeaders) ||
      req.rawHeaders.length % 2 !== 0) {
    return -1;
  }

  let count = 0;

  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    if (typeof req.rawHeaders[i] !== "string" ||
        typeof req.rawHeaders[i + 1] !== "string") {
      return -1;
    }

    if (req.rawHeaders[i].toLowerCase() === name) {
      count++;
    }
  }

  return count;
}

async function readBody(req) {
  const chunks = [];
  let total = 0;

  for await (const chunk of req) {
    if (!Buffer.isBuffer(chunk) &&
        typeof chunk !== "string") {
      throw new Error("INVALID_BODY_CHUNK");
    }

    const bytes = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk);

    total += bytes.length;

    if (total > MAX_BYTES) {
      return { error: "BODY_TOO_LARGE" };
    }

    chunks.push(bytes);
  }

  if (total < 2) {
    return { error: "INVALID_JSON_BODY" };
  }

  const decoded = Buffer.concat(chunks)
    .toString("utf8");

  let body;

  try {
    body = JSON.parse(decoded);
  } catch (_) {
    return { error: "INVALID_JSON_BODY" };
  }

  if (body === null ||
      typeof body !== "object" ||
      Array.isArray(body)) {
    return { error: "INVALID_JSON_BODY" };
  }

  return { body, bytes: total };
}

/*
 * ISOLATED HTTP ROUTE HANDLER.
 *
 * Not wired to server.js.
 * Does not create a database connection itself.
 * Adapter is required and remains responsible for
 * Intent authorization, verified OTP and atomic save.
 */
function createRegistrationSubmitHttpRoute({ adapter } = {}) {
  if (!adapter || typeof adapter.submit !== "function") {
    throw new TypeError("SECURE_SUBMIT_ADAPTER_REQUIRED");
  }

  async function handle(req, res) {
    const pathname = typeof req.url === "string"
      ? req.url.split("?")[0]
      : "";

    if (pathname !== ROUTE) {
      return false;
    }

    try {
      if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        deny(res, 405, "METHOD_NOT_ALLOWED");
        return true;
      }

      if (req.url !== ROUTE) {
        deny(res, 400, "ROUTE_NOT_ALLOWED");
        return true;
      }

      const contentType = uniqueHeader(
        req, "content-type"
      );

      const contentLengthCount = headerCount(
        req, "content-length"
      );

      const transferCount = headerCount(
        req, "transfer-encoding"
      );

      if (!contentType ||
          contentLengthCount < 0 ||
          contentLengthCount > 1 ||
          transferCount < 0 ||
          transferCount > 1 ||
          (contentLengthCount === 1 &&
           transferCount === 1)) {
        deny(res, 400, "INVALID_REQUEST_HEADERS");
        return true;
      }

      const statedLength = contentLengthCount === 1
        ? uniqueHeader(req, "content-length")
        : null;

      if (contentLengthCount === 1 &&
          (!statedLength ||
           !/^(0|[1-9][0-9]*)$/.test(statedLength) ||
           !Number.isSafeInteger(Number(statedLength)))) {
        deny(res, 400, "INVALID_REQUEST_HEADERS");
        return true;
      }

      if (statedLength !== null &&
          Number(statedLength) > MAX_BYTES) {
        deny(res, 413, "BODY_TOO_LARGE");
        return true;
      }

      const firstCheck =
        validateRegistrationSubmitTransport({
          method: req.method,
          requestTarget: req.url,
          contentType,
          bodyBytes: statedLength !== null
            ? Number(statedLength)
            : 2
        });

      if (!firstCheck.ok) {
        const status = firstCheck.error === "BODY_SIZE_INVALID"
          ? 413
          : 400;
        deny(res, status, firstCheck.error);
        return true;
      }

      const parsed = await readBody(req);

      if (parsed.error) {
        deny(
          res,
          parsed.error === "BODY_TOO_LARGE" ? 413 : 400,
          parsed.error
        );
        return true;
      }

      if (statedLength !== null &&
          parsed.bytes !== Number(statedLength)) {
        deny(res, 400, "BODY_LENGTH_MISMATCH");
        return true;
      }

      const secondCheck =
        validateRegistrationSubmitTransport({
          method: req.method,
          requestTarget: req.url,
          contentType,
          bodyBytes: parsed.bytes
        });

      if (!secondCheck.ok) {
        deny(res, 400, secondCheck.error);
        return true;
      }

      const result = await adapter.submit({
        method: req.method,
        requestTarget: req.url,
        contentType,
        bodyBytes: parsed.bytes,
        body: parsed.body
      });

      if (!result ||
          ![201, 400, 401, 409, 503]
            .includes(result.statusCode) ||
          !result.body ||
          typeof result.body.success !== "boolean") {
        deny(res, 503, "REGISTRATION_SERVICE_UNAVAILABLE");
        return true;
      }

      if (result.statusCode === 201 &&
          (result.body.success !== true ||
           result.body.status !== "PENDING")) {
        deny(res, 503, "REGISTRATION_SERVICE_UNAVAILABLE");
        return true;
      }

      send(res, result.statusCode, result.body);
      return true;
    } catch (_) {
      if (!res.headersSent) {
        deny(res, 503, "REGISTRATION_SERVICE_UNAVAILABLE");
      } else if (!res.writableEnded) {
        res.end();
      }
      return true;
    }
  }

  return Object.freeze({ handle });
}

module.exports = Object.freeze({
  createRegistrationSubmitHttpRoute
});