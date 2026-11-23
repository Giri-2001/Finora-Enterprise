"use strict";

// PAISARULE D515-R82
// Isolated HTTP handler. No listener and no database.
// Public exposure must remain disabled.

const {
  ROUTE
} = require("./registrationAutomaticSubmitContract");

const MAX_BYTES = 8192;

function send(res, status, body) {
  const data = JSON.stringify(body);

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY"
  });

  res.end(data);
}

function deny(res, status, error) {
  send(res, status, {
    success: false,
    error
  });
}

function inspectHeaders(req) {
  if (
    !Array.isArray(req.rawHeaders) ||
    req.rawHeaders.length % 2 !== 0 ||
    !req.headers ||
    typeof req.headers !== "object"
  ) {
    return { error: "INVALID_REQUEST_HEADERS" };
  }

  const counts = new Map();
  const values = new Map();

  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const key = req.rawHeaders[i];
    const value = req.rawHeaders[i + 1];

    if (
      typeof key !== "string" ||
      typeof value !== "string"
    ) {
      return { error: "INVALID_REQUEST_HEADERS" };
    }

    const name = key.toLowerCase();

    counts.set(name, (counts.get(name) || 0) + 1);
    values.set(name, value);
  }

  for (const name of [
    "content-type",
    "content-length",
    "transfer-encoding",
    "content-encoding",
    "expect"
  ]) {
    if ((counts.get(name) || 0) > 1) {
      return { error: "INVALID_REQUEST_HEADERS" };
    }
  }

  const contentType = values.get("content-type");

  if (
    typeof contentType !== "string" ||
    !/^application\/json(?:;\s*charset=utf-8)?$/i.test(
      contentType.trim()
    )
  ) {
    return { error: "INVALID_CONTENT_TYPE" };
  }

  if (
    counts.has("content-encoding") ||
    counts.has("expect")
  ) {
    return { error: "INVALID_REQUEST_HEADERS" };
  }

  const hasLength = counts.has("content-length");
  const hasTransfer = counts.has("transfer-encoding");

  if (hasLength && hasTransfer) {
    return { error: "INVALID_REQUEST_HEADERS" };
  }

  if (!hasLength && !hasTransfer) {
    return { error: "INVALID_REQUEST_HEADERS" };
  }

  if (hasTransfer &&
      values.get("transfer-encoding").toLowerCase().trim()
        !== "chunked") {
    return { error: "INVALID_REQUEST_HEADERS" };
  }

  let statedLength = null;

  if (hasLength) {
    const raw = values.get("content-length");

    if (!/^(0|[1-9][0-9]*)$/.test(raw)) {
      return { error: "INVALID_REQUEST_HEADERS" };
    }

    statedLength = Number(raw);

    if (!Number.isSafeInteger(statedLength)) {
      return { error: "INVALID_REQUEST_HEADERS" };
    }

    if (statedLength > MAX_BYTES) {
      return { error: "BODY_TOO_LARGE" };
    }

    if (statedLength < 2) {
      return { error: "INVALID_JSON_BODY" };
    }
  }

  return { statedLength };
}

async function readBody(req, statedLength) {
  const chunks = [];
  let total = 0;

  for await (const chunk of req) {
    if (
      !Buffer.isBuffer(chunk) &&
      typeof chunk !== "string"
    ) {
      return { error: "INVALID_JSON_BODY" };
    }

    const data = Buffer.isBuffer(chunk)
      ? chunk : Buffer.from(chunk);

    total += data.length;

    if (total > MAX_BYTES) {
      return { error: "BODY_TOO_LARGE" };
    }

    chunks.push(data);
  }

  if (
    total < 2 ||
    (statedLength !== null && total !== statedLength)
  ) {
    return { error: "INVALID_JSON_BODY" };
  }

  let decoded;

  try {
    decoded = new TextDecoder("utf-8", {
      fatal: true
    }).decode(Buffer.concat(chunks));
  } catch (_) {
    return { error: "INVALID_JSON_BODY" };
  }

  let body;

  try {
    body = JSON.parse(decoded);
  } catch (_) {
    return { error: "INVALID_JSON_BODY" };
  }

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    return { error: "INVALID_JSON_BODY" };
  }

  return { body, bytes: total };
}

function createRegistrationAutomaticSubmitHttpRoute({
  adapter
} = {}) {
  if (!adapter || typeof adapter.submit !== "function") {
    throw new TypeError("SECURE_AUTOMATIC_ADAPTER_REQUIRED");
  }

  async function handle(req, res) {
    const pathname = typeof req.url === "string"
      ? req.url.split("?")[0] : "";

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

      const headers = inspectHeaders(req);

      if (headers.error) {
        deny(
          res,
          headers.error === "BODY_TOO_LARGE" ? 413 : 400,
          headers.error
        );
        return true;
      }

      const parsed = await readBody(
        req,
        headers.statedLength
      );

      if (parsed.error) {
        deny(
          res,
          parsed.error === "BODY_TOO_LARGE" ? 413 : 400,
          parsed.error
        );
        return true;
      }

      const result = await adapter.submit({
        body: parsed.body
      });

      if (
        !result ||
        ![201, 400, 401, 409, 503].includes(
          result.statusCode
        ) ||
        !result.body ||
        typeof result.body.success !== "boolean"
      ) {
        deny(res, 503, "REGISTRATION_SERVICE_UNAVAILABLE");
        return true;
      }

      if (
        result.statusCode === 201 &&
        (
          result.body.success !== true ||
          result.body.status !== "SELF_REGISTERED" ||
          result.body.accessStatus !== "LOCKED"
        )
      ) {
        deny(res, 503, "REGISTRATION_SERVICE_UNAVAILABLE");
        return true;
      }

      if (
        result.statusCode !== 201 &&
        result.body.success !== false
      ) {
        deny(res, 503, "REGISTRATION_SERVICE_UNAVAILABLE");
        return true;
      }

      // Explicitly restrict response fields.
      if (result.statusCode === 201) {
        if (
          typeof result.body.registrationIntentId !==
          "string"
        ) {
          deny(res, 503, "REGISTRATION_SERVICE_UNAVAILABLE");
          return true;
        }

        send(res, 201, {
          success: true,
          status: "SELF_REGISTERED",
          registrationIntentId:
            result.body.registrationIntentId,
          accessStatus: "LOCKED"
        });
      } else {
        send(res, result.statusCode, {
          success: false,
          error:
            typeof result.body.error === "string"
              ? result.body.error
              : "REGISTRATION_SERVICE_UNAVAILABLE"
        });
      }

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
  createRegistrationAutomaticSubmitHttpRoute
});