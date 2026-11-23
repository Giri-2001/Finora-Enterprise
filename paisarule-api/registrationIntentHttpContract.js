"use strict";

const ROUTE = "/registration/intents";

const GMAIL = /^[a-z0-9._%+-]+@gmail\.com$/;

function fail(error) {
  return Object.freeze({
    ok: false,
    error
  });
}

/*
 * Registration Intent HTTP input contract.
 *
 * This is validation only.
 *
 * No database access, token issuance, email delivery,
 * HTTP server registration or authentication bypass.
 *
 * A future public route MUST independently enforce
 * server-side rate limits and trusted peer identity.
 */

function validateRegistrationIntentInput(input) {
  if (!input ||
      typeof input !== "object" ||
      Array.isArray(input)) {
    return fail("INVALID_REQUEST");
  }

  const keys = Object.keys(input);

  if (keys.length !== 1 || keys[0] !== "email") {
    return fail("INVALID_REQUEST_FIELDS");
  }

  if (typeof input.email !== "string") {
    return fail("INVALID_GMAIL");
  }

  const email = input.email.trim().toLowerCase();

  if (email.length > 254 || !GMAIL.test(email)) {
    return fail("INVALID_GMAIL");
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({ email })
  });
}

function validateRegistrationIntentTransport(input) {
  if (!input || input.method !== "POST") {
    return fail("METHOD_NOT_ALLOWED");
  }

  if (input.requestTarget !== ROUTE) {
    return fail("ROUTE_NOT_ALLOWED");
  }

  if (typeof input.contentType !== "string" ||
      !/^application\/json(?:\s*;\s*charset=utf-8)?$/i
        .test(input.contentType.trim())) {
    return fail("JSON_CONTENT_TYPE_REQUIRED");
  }

  if (!Number.isSafeInteger(input.bodyBytes) ||
      input.bodyBytes < 2 ||
      input.bodyBytes > 1024) {
    return fail("BODY_SIZE_INVALID");
  }

  return Object.freeze({ ok: true });
}

module.exports = Object.freeze({
  ROUTE,
  validateRegistrationIntentInput,
  validateRegistrationIntentTransport
});