"use strict";

const {
  ROUTE,
  MAX_BODY_BYTES
} = require("./registrationOtpVerifyHttpContract");

/*
 * STANDALONE NODE HTTP HANDLER.
 *
 * No listener is started by this module.
 * No production route is registered.
 *
 * The supplied adapter must enforce the existing
 * OTP Verify HTTP Contract and Atomic V2 checks.
 *
 * Never log body, OTP, bearer token or DB errors.
 */

function createRegistrationOtpVerifyHttpRoute({
  adapter
} = {}) {
  if (!adapter || typeof adapter.submit !== "function") {
    throw new TypeError("VERIFY_ADAPTER_REQUIRED");
  }

  function send(res, code, status) {
    const body = JSON.stringify({
      success: code === 200,
      status
    });

    res.writeHead(code, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      Pragma: "no-cache",
      "X-Content-Type-Options": "nosniff"
    });

    res.end(body);
  }

  async function handle(req, res) {
    const target = req && req.url;

    if (typeof target !== "string" ||
        target !== ROUTE &&
        !target.startsWith(ROUTE + "?")) {
      return false;
    }

    if (req.method !== "POST") {
      send(res, 405, "METHOD_NOT_ALLOWED");
      return true;
    }

    if (target !== ROUTE) {
      send(res, 400, "INVALID_OTP_REQUEST");
      return true;
    }

    const headers = req.headers || {};
    const contentType = headers["content-type"];
    const authorization = headers.authorization;
    const lengthHeader = headers["content-length"];

    if (Array.isArray(contentType) ||
        Array.isArray(authorization) ||
        Array.isArray(lengthHeader) ||
        headers["content-encoding"] !== undefined) {
      send(res, 400, "INVALID_OTP_REQUEST");
      return true;
    }

    if (lengthHeader !== undefined) {
      if (typeof lengthHeader !== "string" ||
          !/^(0|[1-9][0-9]*)$/.test(lengthHeader) ||
          !Number.isSafeInteger(Number(lengthHeader))) {
        send(res, 400, "INVALID_OTP_REQUEST");
        return true;
      }

      if (Number(lengthHeader) > MAX_BODY_BYTES) {
        send(res, 413, "OTP_BODY_TOO_LARGE");
        return true;
      }
    }

    let bodyBytes = 0;
    const chunks = [];

    try {
      for await (const chunk of req) {
        if (!Buffer.isBuffer(chunk)) {
          throw new Error("INVALID_REQUEST_CHUNK");
        }

        bodyBytes += chunk.length;

        if (bodyBytes > MAX_BODY_BYTES) {
          send(res, 413, "OTP_BODY_TOO_LARGE");
          return true;
        }

        chunks.push(chunk);
      }

      if (lengthHeader !== undefined &&
          Number(lengthHeader) !== bodyBytes) {
        send(res, 400, "INVALID_OTP_REQUEST");
        return true;
      }

      let body;

      try {
        body = JSON.parse(
          Buffer.concat(chunks, bodyBytes).toString("utf8")
        );
      } catch {
        send(res, 400, "INVALID_OTP_REQUEST");
        return true;
      }

      const result = await adapter.submit({
        method: req.method,
        requestTarget: target,
        contentType,
        bodyBytes,
        authorization,
        body
      });

      const allowedCodes = new Set([
        200, 400, 429, 503
      ]);

      const allowedStatuses = new Set([
        "OTP_VERIFIED",
        "OTP_NOT_VERIFIED",
        "OTP_VERIFY_LOCKED",
        "OTP_VERIFY_UNAVAILABLE",
        "INVALID_OTP_REQUEST"
      ]);

      if (!result ||
          !allowedCodes.has(result.statusCode) ||
          !result.body ||
          !allowedStatuses.has(result.body.status)) {
        send(res, 503, "OTP_VERIFY_UNAVAILABLE");
        return true;
      }

      const code = result.statusCode;
      const status = result.body.status;

      if (
        (code === 200 && status !== "OTP_VERIFIED") ||
        (code !== 200 && status === "OTP_VERIFIED")
      ) {
        send(res, 503, "OTP_VERIFY_UNAVAILABLE");
        return true;
      }

      send(res, code, status);
      return true;
    } catch {
      if (!res.writableEnded) {
        send(res, 503, "OTP_VERIFY_UNAVAILABLE");
      }
      return true;
    }
  }

  return Object.freeze({ handle });
}

module.exports = Object.freeze({
  createRegistrationOtpVerifyHttpRoute
});