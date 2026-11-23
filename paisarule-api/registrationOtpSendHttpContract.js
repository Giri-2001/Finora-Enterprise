"use strict";

const ROUTE = "/registration/otp/send";
const MAX_BODY_BYTES = 1024;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GMAIL =
  /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/i;

const BEARER =
  /^Bearer ([a-f0-9]{64})$/;

/*
 * OTP SEND HTTP INPUT CONTRACT ONLY.
 *
 * No database access, OTP generation, email sending
 * or public route registration is performed here.
 *
 * HTTP handler must independently enforce the
 * streaming byte limit before calling these functions.
 *
 * The authenticated backend must derive trustedIp
 * from an approved ingress policy, never JSON input
 * or untrusted forwarding headers.
 */

function fail(error) {
  return Object.freeze({
    ok: false,
    error
  });
}

function validateOtpSendInput(body) {
  if (!body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.getPrototypeOf(body) !==
        Object.prototype) {
    return fail("INVALID_OTP_SEND_BODY");
  }

  const allowedKeys = [
    "registrationIntentId",
    "email"
  ];

  const keys = Object.keys(body);

  if (keys.length !== allowedKeys.length ||
      keys.some(key => !allowedKeys.includes(key))) {
    return fail("INVALID_OTP_SEND_FIELDS");
  }

  if (typeof body.registrationIntentId !== "string" ||
      !UUID.test(body.registrationIntentId)) {
    return fail("INVALID_REGISTRATION_INTENT");
  }

  if (typeof body.email !== "string" ||
      body.email.length > 254 ||
      !GMAIL.test(body.email)) {
    return fail("INVALID_OTP_SEND_EMAIL");
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      registrationIntentId:
        body.registrationIntentId.toLowerCase(),
      email: body.email.toLowerCase()
    })
  });
}

function validateOtpSendTransport({
  method,
  requestTarget,
  contentType,
  bodyBytes,
  authorization
} = {}) {
  if (requestTarget !== ROUTE) {
    return fail("INVALID_OTP_SEND_ROUTE");
  }

  if (method !== "POST") {
    return fail("METHOD_NOT_ALLOWED");
  }

  if (typeof contentType !== "string" ||
      !/^application\/json(?:;\s*charset=utf-8)?$/i
        .test(contentType)) {
    return fail("INVALID_CONTENT_TYPE");
  }

  if (!Number.isSafeInteger(bodyBytes) ||
      bodyBytes < 2 ||
      bodyBytes > MAX_BODY_BYTES) {
    return fail("INVALID_BODY_SIZE");
  }

  if (typeof authorization !== "string") {
    return fail("INVALID_AUTHORIZATION");
  }

  const match = BEARER.exec(authorization);

  if (!match) {
    return fail("INVALID_AUTHORIZATION");
  }

  return Object.freeze({
    ok: true,
    bearerToken: match[1]
  });
}

module.exports = Object.freeze({
  ROUTE,
  MAX_BODY_BYTES,
  validateOtpSendInput,
  validateOtpSendTransport
});