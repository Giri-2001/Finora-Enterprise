"use strict";
const { isIP } = require("node:net");
const {
  ROUTE, MAX_BODY_BYTES,
  validateOtpSendInput,
  validateOtpSendTransport
} = require("./registrationOtpSendHttpContract");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function reply(res, code, status, challengeId) {
  const body = { success: code === 200, status };
  if (code === 200 && challengeId) body.challengeId = challengeId;
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(JSON.stringify(body));
}

function createRegistrationProductionOtpSendRoute({
  service, trustedIngress, enabled = false
} = {}) {
  if (!service || typeof service.send !== "function") {
    throw new TypeError("OTP_SEND_SERVICE_REQUIRED");
  }

  async function handle(req, res) {
    if (!req || typeof req.url !== "string" ||
        (req.url !== ROUTE && !req.url.startsWith(ROUTE + "?"))) {
      return false;
    }

    if (enabled !== true || !trustedIngress ||
        typeof trustedIngress.resolve !== "function") {
      reply(res, 503, "OTP_SEND_DISABLED");
      return true;
    }

    let trustedIp = null;
    try { trustedIp = trustedIngress.resolve(req); }
    catch (_) { trustedIp = null; }

    if (typeof trustedIp !== "string" || !isIP(trustedIp)) {
      reply(res, 403, "OTP_INGRESS_DENIED");
      return true;
    }

    if (req.method !== "POST") {
      reply(res, 405, "METHOD_NOT_ALLOWED");
      return true;
    }
    if (req.url !== ROUTE) {
      reply(res, 400, "INVALID_OTP_REQUEST");
      return true;
    }

    const h = req.headers || {};
    const contentType = h["content-type"];
    const authorization = h.authorization;
    const declared = h["content-length"];

    if (Array.isArray(contentType) ||
        Array.isArray(authorization) ||
        Array.isArray(declared) ||
        h["content-encoding"] !== undefined ||
        (h["transfer-encoding"] !== undefined &&
         declared !== undefined)) {
      reply(res, 400, "INVALID_OTP_REQUEST");
      return true;
    }

    if (declared !== undefined &&
        (typeof declared !== "string" ||
         !/^(0|[1-9][0-9]*)$/.test(declared) ||
         !Number.isSafeInteger(Number(declared)))) {
      reply(res, 400, "INVALID_OTP_REQUEST");
      return true;
    }
    if (declared !== undefined &&
        Number(declared) > MAX_BODY_BYTES) {
      reply(res, 413, "OTP_BODY_TOO_LARGE");
      return true;
    }

    try {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        if (!Buffer.isBuffer(chunk)) {
          throw new Error("INVALID_CHUNK");
        }
        bytes += chunk.length;
        if (bytes > MAX_BODY_BYTES) {
          reply(res, 413, "OTP_BODY_TOO_LARGE");
          return true;
        }
        chunks.push(chunk);
      }
      if (declared !== undefined && Number(declared) !== bytes) {
        reply(res, 400, "INVALID_OTP_REQUEST");
        return true;
      }

      const transport = validateOtpSendTransport({
        method: req.method, requestTarget: req.url,
        contentType, bodyBytes: bytes, authorization
      });
      if (!transport.ok) {
        reply(res, 400, "INVALID_OTP_REQUEST");
        return true;
      }

      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks, bytes).toString("utf8"));
      } catch (_) {
        reply(res, 400, "INVALID_OTP_REQUEST");
        return true;
      }

      const input = validateOtpSendInput(body);
      if (!input.ok) {
        reply(res, 400, "INVALID_OTP_REQUEST");
        return true;
      }

      const outcome = await service.send({
        registrationIntentId: input.value.registrationIntentId,
        email: input.value.email,
        bearerToken: transport.bearerToken,
        trustedIp
      });

      if (outcome && outcome.status === "OTP_SENT" &&
          typeof outcome.challengeId === "string" &&
          UUID.test(outcome.challengeId)) {
        reply(res, 200, "OTP_SENT", outcome.challengeId.toLowerCase());
      } else if (outcome &&
                 outcome.status === "OTP_REQUEST_NOT_ACCEPTED") {
        reply(res, 429, "OTP_REQUEST_NOT_ACCEPTED");
      } else if (outcome &&
                 outcome.status === "DELIVERY_CONFIRMATION_PENDING") {
        reply(res, 202, "DELIVERY_CONFIRMATION_PENDING");
      } else {
        reply(res, 503, "OTP_SEND_UNAVAILABLE");
      }
      return true;
    } catch (_) {
      if (!res.writableEnded) reply(res, 503, "OTP_SEND_UNAVAILABLE");
      return true;
    }
  }
  return Object.freeze({ handle });
}

module.exports = Object.freeze({
  createRegistrationProductionOtpSendRoute
});
