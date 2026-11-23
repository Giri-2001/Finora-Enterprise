"use strict";

// PAISARULE D407
// Validation-only automatic registration contract.
//
// No HTTP listener, no database connection,
// no OTP verification, no password hashing,
// no registration authorization.
//
// The trusted integration must perform all
// authoritative checks before committing.

const {
  validateRegistrationSubmit
} = require("./registrationSubmitHttpContract");

const ROUTE = "/registration/automatic/submit";

const FIELDS = Object.freeze([
  "registrationIntentId",
  "email",
  "challengeId",
  "bearerToken",
  "profile",
  "password",
  "confirmPassword"
]);

function fail(error) {
  return Object.freeze({
    ok: false,
    error
  });
}

function validPassword(value) {
  return (
    typeof value === "string" &&
    value.length >= 12 &&
    value.length <= 128 &&
    Buffer.byteLength(value, "utf8") <= 256 &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

function validateAutomaticRegistrationSubmit(input) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    return fail("INVALID_REQUEST");
  }

  const keys = Object.keys(input);

  if (
    keys.length !== FIELDS.length ||
    keys.some(key => !FIELDS.includes(key))
  ) {
    return fail("INVALID_REQUEST_FIELDS");
  }

  // Preserve existing Gmail, Intent, bearer token
  // and Business Profile validation unchanged.
  const legacyFields = {
    registrationIntentId: input.registrationIntentId,
    email: input.email,
    challengeId: input.challengeId,
    bearerToken: input.bearerToken,
    profile: input.profile
  };

  const checked = validateRegistrationSubmit(legacyFields);

  if (!checked.ok) {
    return fail(checked.error);
  }

  if (
    !validPassword(input.password) ||
    !validPassword(input.confirmPassword)
  ) {
    return fail("INVALID_PASSWORD");
  }

  if (input.password !== input.confirmPassword) {
    return fail("PASSWORD_MISMATCH");
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      finalSaveArgs: checked.value,
      password: input.password,
      confirmPassword: input.confirmPassword
    })
  });
}

module.exports = Object.freeze({
  ROUTE,
  validateAutomaticRegistrationSubmit
});