"use strict";

const {
  ROUTE,
  MAX_BODY_BYTES,
  validateOtpSendInput,
  validateOtpSendTransport
} = require("./registrationOtpSendHttpContract");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/*
 * INTERNAL STANDALONE NODE HTTP HANDLER.
 *
 * No listener is started or registered here.
 * No database, email or production configuration
 * is loaded by this module.
 *
 * Temporary local-only security boundary:
 * both ends of the socket must be loopback.
 * Do not infer client IP from forwarded headers.
 *
 * Production reverse-proxy policy requires
 * separate design, review and authorization.
 */

function loopback(value) {
  return value === "127.0.0.1" || value === "::1";
}

function createRegistrationOtpSendHttpRoute({
  service
} = {}) {
  if (!service || typeof service.send !== "function") {
    throw new TypeError("OTP_SEND_SERVICE_REQUIRED");
  }

  function reply(res, statusCode, status, challengeId) {
    const body = {
      success: statusCode === 200,
      status
    };

    if (statusCode === 200 && challengeId) {
      body.challengeId = challengeId;
    }

    res.writeHead(statusCode, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      Pragma: "no-cache",
      "X-Content-Type-Options": "nosniff"
    });

    res.end(JSON.stringify(body));
  }

  async function handle(req, res) {
    const target = req && req.url;

    if (typeof target !== "string" ||
        (target !== ROUTE &&
         !target.startsWith(ROUTE + "?"))) {
      return false;
    }

    // Local-only until authenticated proxy ingress
    // and abuse controls are separately approved.
    const socket = req.socket;

    if (!socket ||
        !loopback(socket.remoteAddress) ||
        !loopback(socket.localAddress)) {
      reply(res, 403, "OTP_SEND_DISABLED");
      return true;
    }

    if (req.method !== "POST") {
      reply(res, 405, "METHOD_NOT_ALLOWED");
      return true;
    }

    if (target !== ROUTE) {
      reply(res, 400, "INVALID_OTP_REQUEST");
      return true;
    }

    const headers = req.headers || {};
    const contentType = headers["content-type"];
    const authorization = headers.authorization;
    const lengthHeader = headers["content-length"];

    if (Array.isArray(contentType) ||
        Array.isArray(authorization) ||
        Array.isArray(lengthHeader) ||
        headers["content-encoding"] !== undefined ||
        headers["transfer-encoding"] !== undefined &&
          lengthHeader !== undefined) {
      reply(res, 400, "INVALID_OTP_REQUEST");
      return true;
    }

    if (lengthHeader !== undefined) {
      if (typeof lengthHeader !== "string" ||
          !/^(0|[1-9][0-9]*)$/.test(lengthHeader) ||
          !Number.isSafeInteger(Number(lengthHeader))) {
        reply(res, 400, "INVALID_OTP_REQUEST");
        return true;
      }

      if (Number(lengthHeader) > MAX_BODY_BYTES) {
        reply(res, 413, "OTP_BODY_TOO_LARGE");
        return true;
      }
    }

    const chunks = [];
    let size = 0;

    try {
      for await (const chunk of req) {
        if (!Buffer.isBuffer(chunk)) {
          throw new Error("NON_BINARY_REQUEST_CHUNK");
        }

        size += chunk.length;

        if (size > MAX_BODY_BYTES) {
          reply(res, 413, "OTP_BODY_TOO_LARGE");
          return true;
        }

        chunks.push(chunk);
      }

      if (lengthHeader !== undefined &&
          Number(lengthHeader) !== size) {
        reply(res, 400, "INVALID_OTP_REQUEST");
        return true;
      }

      const transport = validateOtpSendTransport({
        method: req.method,
        requestTarget: target,
        contentType,
        bodyBytes: size,
        authorization
      });

      if (!transport.ok) {
        reply(res, 400, "INVALID_OTP_REQUEST");
        return true;
      }

      let body;

      try {
        body = JSON.parse(
          Buffer.concat(chunks, size).toString("utf8")
        );
      } catch {
        reply(res, 400, "INVALID_OTP_REQUEST");
        return true;
      }

      const input = validateOtpSendInput(body);

      if (!input.ok) {
        reply(res, 400, "INVALID_OTP_REQUEST");
        return true;
      }

      const result = await service.send({
        registrationIntentId:
          input.value.registrationIntentId,
        email: input.value.email,
        bearerToken: transport.bearerToken,
        trustedIp: socket.remoteAddress
      });

      // Only explicitly known outcomes may reach
      // the HTTP response. No service internals,
      // OTP values, tokens or provider details.
      if (result &&
          result.status === "OTP_SENT" &&
          typeof result.challengeId === "string" &&
          UUID.test(result.challengeId)) {
        reply(
          res,
          200,
          "OTP_SENT",
          result.challengeId.toLowerCase()
        );
        return true;
      }

      if (result &&
          result.status === "DELIVERY_CONFIRMATION_PENDING") {
        reply(res, 202, "DELIVERY_CONFIRMATION_PENDING");
        return true;
      }

      if (result &&
          result.status === "OTP_REQUEST_NOT_ACCEPTED") {
        reply(res, 429, "OTP_REQUEST_NOT_ACCEPTED");
        return true;
      }

      if (result &&
          result.status === "INVALID_REQUEST") {
        reply(res, 400, "INVALID_OTP_REQUEST");
        return true;
      }

      reply(res, 503, "OTP_SEND_UNAVAILABLE");
      return true;
    } catch {
      if (!res.writableEnded) {
        reply(res, 503, "OTP_SEND_UNAVAILABLE");
      }
      return true;
    }
  }

  return Object.freeze({ handle });
}

module.exports = Object.freeze({
  createRegistrationOtpSendHttpRoute
});