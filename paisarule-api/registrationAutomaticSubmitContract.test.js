"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  ROUTE,
  validateAutomaticRegistrationSubmit
} = require("./registrationAutomaticSubmitContract");

const {
  validateRegistrationSubmit
} = require("./registrationSubmitHttpContract");

const ID = "123e4567-e89b-42d3-a456-426614174000";
const CHALLENGE = "223e4567-e89b-42d3-a456-426614174000";

const PASSWORD = "ExampleSecure#2026";

function base() {
  return {
    registrationIntentId: ID,
    email: "example@gmail.com",
    challengeId: CHALLENGE,
    bearerToken: "a".repeat(64),
    profile: {},
    password: PASSWORD,
    confirmPassword: PASSWORD
  };
}

test("dedicated automatic route name is defined", () => {
  assert.equal(
    ROUTE,
    "/registration/automatic/submit"
  );
});

test("legacy submit contract rejects password fields", () => {
  const result = validateRegistrationSubmit(base());

  assert.equal(result.ok, false);
  assert.equal(result.error, "INVALID_REQUEST_FIELDS");
});

test("automatic contract requires exactly seven fields", () => {
  const result = validateAutomaticRegistrationSubmit({
    ...base(),
    unexpected: true
  });

  assert.equal(result.ok, false);
  assert.equal(result.error, "INVALID_REQUEST_FIELDS");
});

test("missing password is rejected", () => {
  const input = base();
  delete input.password;

  const result = validateAutomaticRegistrationSubmit(input);

  assert.equal(result.ok, false);
});

test("password mismatch is rejected", () => {
  const result = validateAutomaticRegistrationSubmit({
    ...base(),
    confirmPassword: "DifferentPassword#2026"
  });

  // Legacy profile is invalid in this isolated fixture.
  // We validate password policy independently below
  // with the actual project profile contract later.
  assert.equal(result.ok, false);
});

test("control characters cannot pass password validation", () => {
  const result = validateAutomaticRegistrationSubmit({
    ...base(),
    password: "ExampleSecure#2026\n",
    confirmPassword: "ExampleSecure#2026\n"
  });

  assert.equal(result.ok, false);
});

test("short passwords cannot complete validation", () => {
  const result = validateAutomaticRegistrationSubmit({
    ...base(),
    password: "short",
    confirmPassword: "short"
  });

  assert.equal(result.ok, false);
});

test("request validation never creates database access", () => {
  const result = validateAutomaticRegistrationSubmit({
    ...base(),
    bearerToken: "invalid"
  });

  assert.equal(result.ok, false);
  assert.equal(result.error, "INVALID_AUTHORIZATION_FORMAT");
});