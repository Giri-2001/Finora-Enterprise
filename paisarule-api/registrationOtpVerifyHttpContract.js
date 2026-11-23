"use strict";

const ROUTE = "/registration/otp/verify";
const MAX_BODY_BYTES = 2048;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GMAIL =
  /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/i;

const OTP = /^[0-9]{6}$/;
const BEARER = /^Bearer ([a-f0-9]{64})$/;

/*
 * PUBLIC INPUT CONTRACT ONLY.
 * No database connection or OTP verification here.
 *
 * Security:
 * - Exact POST route; query strings rejected.
 * - Bearer token belongs in Authorization header.
 * - OTP belongs in JSON body, never URL or logs.
 * - No unexpected JSON fields.
 * - No secret values in validation errors.
 *
 * Future HTTP handler must enforce request streaming
 * size limit independently before parsing JSON.
 */

function fail(error) {
  return Object.freeze({ ok: false, error });
}

function validateOtpVerifyInput(body) {
  if (!body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.getPrototypeOf(body) !== Object.prototype) {
    return fail("INVALID_OTP_BODY");
  }

  const allowedKeys = [
    "registrationIntentId",
    "email",
    "challengeId",
    "otpCode"
  ];

  const keys = Object.keys(body);

  if (keys.length !== allowedKeys.length ||
      keys.some(key => !allowedKeys.includes(key))) {
    return fail("INVALID_OTP_FIELDS");
  }

  const {
    registrationIntentId,
    email,
    challengeId,
    otpCode
  } = body;

  if (typeof registrationIntentId !== "string" ||
      !UUID.test(registrationIntentId) ||
      typeof challengeId !== "string" ||
      !UUID.test(challengeId)) {
    return fail("INVALID_OTP_IDENTIFIERS");
  }

  if (typeof email !== "string" ||
      email.length > 254 ||
      !GMAIL.test(email)) {
    return fail("INVALID_OTP_EMAIL");
  }

  if (typeof otpCode !== "string" ||
      !OTP.test(otpCode)) {
    return fail("INVALID_OTP_CODE");
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      registrationIntentId:
        registrationIntentId.toLowerCase(),
      email: email.toLowerCase(),
      challengeId: challengeId.toLowerCase(),
      otpCode
    })
  });
}

function validateOtpVerifyTransport({
  method,
  requestTarget,
  contentType,
  bodyBytes,
  authorization
} = {}) {
  if (requestTarget !== ROUTE) {
    return fail("INVALID_OTP_ROUTE");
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
  validateOtpVerifyInput,
  validateOtpVerifyTransport
});