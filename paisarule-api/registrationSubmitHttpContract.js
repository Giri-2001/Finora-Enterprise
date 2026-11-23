"use strict";

const {
  validateRegistrationBusinessProfile
} = require("./registrationBusinessProfileContract");

const ROUTE = "/registration/applications/submit";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GMAIL =
  /^[a-z0-9._%+-]+@gmail\.com$/;

const TOKEN = /^[a-f0-9]{64}$/;

function fail(code) {
  return Object.freeze({
    ok: false,
    error: code
  });
}

/*
 * Input validation ONLY.
 *
 * This module does NOT verify OTPs, authorize
 * Registration Intents, issue credentials,
 * create applications, or expose an HTTP route.
 *
 * The authenticated atomic save service remains
 * the only authority for a successful submission.
 */

function validateRegistrationSubmit(input) {
  if (!input || typeof input !== "object" ||
      Array.isArray(input)) {
    return fail("INVALID_REQUEST");
  }

  const allowed = [
    "registrationIntentId",
    "email",
    "challengeId",
    "bearerToken",
    "profile"
  ];

  if (
    Object.keys(input).length !== allowed.length ||
    Object.keys(input).some(key => !allowed.includes(key))
  ) {
    return fail("INVALID_REQUEST_FIELDS");
  }

  if (
    typeof input.registrationIntentId !== "string" ||
    !UUID.test(input.registrationIntentId) ||
    typeof input.challengeId !== "string" ||
    !UUID.test(input.challengeId)
  ) {
    return fail("INVALID_REGISTRATION_REFERENCE");
  }

  if (typeof input.email !== "string") {
    return fail("INVALID_GMAIL");
  }

  const email = input.email.trim().toLowerCase();

  if (email.length > 254 || !GMAIL.test(email)) {
    return fail("INVALID_GMAIL");
  }

  if (
    typeof input.bearerToken !== "string" ||
    !TOKEN.test(input.bearerToken)
  ) {
    return fail("INVALID_AUTHORIZATION_FORMAT");
  }

  const checkedProfile =
    validateRegistrationBusinessProfile(input.profile);

  if (!checkedProfile.ok) {
    return fail("INVALID_BUSINESS_PROFILE");
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      registrationIntentId:
        input.registrationIntentId.toLowerCase(),
      email,
      challengeId: input.challengeId.toLowerCase(),
      bearerToken: input.bearerToken,
      profile: checkedProfile.value
    })
  });
}

function validateRegistrationSubmitTransport(input) {
  if (!input || input.method !== "POST") {
    return fail("METHOD_NOT_ALLOWED");
  }

  if (input.requestTarget !== ROUTE) {
    return fail("ROUTE_NOT_ALLOWED");
  }

  if (
    typeof input.contentType !== "string" ||
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i
      .test(input.contentType.trim())
  ) {
    return fail("JSON_CONTENT_TYPE_REQUIRED");
  }

  if (
    !Number.isSafeInteger(input.bodyBytes) ||
    input.bodyBytes < 2 ||
    input.bodyBytes > 8192
  ) {
    return fail("BODY_SIZE_INVALID");
  }

  return Object.freeze({ ok: true });
}

module.exports = Object.freeze({
  ROUTE,
  validateRegistrationSubmit,
  validateRegistrationSubmitTransport
});