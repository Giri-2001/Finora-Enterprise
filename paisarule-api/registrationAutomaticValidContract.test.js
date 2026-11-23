"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  ROUTE,
  validateAutomaticRegistrationSubmit
} = require("./registrationAutomaticSubmitContract");

const {
  validateRegistrationSubmit
} = require("./registrationSubmitHttpContract");

const {
  prepareAutomaticOwnerPassword
} = require("./registrationAutomaticOwnerPassword");

const ID = "123e4567-e89b-42d3-a456-426614174000";
const CHALLENGE = "223e4567-e89b-42d3-a456-426614174000";
const PASSWORD = "ExampleSecure#2026";

function valid(overrides = {}) {
  return {
    registrationIntentId: ID,
    email: "example@gmail.com",
    challengeId: CHALLENGE,
    bearerToken: "a".repeat(64),
    profile: {
      businessName: "Sri Lakshmi Finance",
      branchArea: "Piler Branch",
      ownerName: "Test Owner",
      whatsapp: "9876543210",
      username: "testbranch1"
    },
    password: PASSWORD,
    confirmPassword: PASSWORD,
    ...overrides
  };
}

test("01 valid seven-field registration accepted", () => {
  const result = validateAutomaticRegistrationSubmit(valid());

  assert.equal(result.ok, true);
  assert.equal(ROUTE, "/registration/automatic/submit");

  assert.equal(result.value.finalSaveArgs.registrationIntentId, ID);
  assert.equal(result.value.finalSaveArgs.email, "example@gmail.com");
  assert.equal(result.value.finalSaveArgs.challengeId, CHALLENGE);
  assert.equal(result.value.finalSaveArgs.profile.username, "testbranch1");

  assert.equal(result.value.password, PASSWORD);
  assert.equal(result.value.confirmPassword, PASSWORD);
});

test("02 valid profile is normalized", () => {
  const input = valid({
    profile: {
      ...valid().profile,
      businessName: "  Sri   Lakshmi Finance  ",
      branchArea: "  Piler   Branch  ",
      ownerName: "  Test   Owner  "
    }
  });

  const result = validateAutomaticRegistrationSubmit(input);

  assert.equal(result.ok, true);
  assert.equal(
    result.value.finalSaveArgs.profile.businessName,
    "Sri Lakshmi Finance"
  );
  assert.equal(
    result.value.finalSaveArgs.profile.branchArea,
    "Piler Branch"
  );
});

test("03 password mismatch rejected for exact reason", () => {
  const result = validateAutomaticRegistrationSubmit(valid({
    confirmPassword: "DifferentSecure#2026"
  }));

  assert.equal(result.ok, false);
  assert.equal(result.error, "PASSWORD_MISMATCH");
});

test("04 short password rejected for exact reason", () => {
  const result = validateAutomaticRegistrationSubmit(valid({
    password: "short",
    confirmPassword: "short"
  }));

  assert.equal(result.ok, false);
  assert.equal(result.error, "INVALID_PASSWORD");
});

test("05 password control characters rejected", () => {
  const result = validateAutomaticRegistrationSubmit(valid({
    password: PASSWORD + "\n",
    confirmPassword: PASSWORD + "\n"
  }));

  assert.equal(result.ok, false);
  assert.equal(result.error, "INVALID_PASSWORD");
});

test("06 password over UTF-8 byte limit rejected", () => {
  const huge = "అ".repeat(100);

  const result = validateAutomaticRegistrationSubmit(valid({
    password: huge,
    confirmPassword: huge
  }));

  assert.equal(result.ok, false);
  assert.equal(result.error, "INVALID_PASSWORD");
});

test("07 invalid business profile rejected", () => {
  const result = validateAutomaticRegistrationSubmit(valid({
    profile: {
      ...valid().profile,
      whatsapp: "12345"
    }
  }));

  assert.equal(result.ok, false);
  assert.equal(result.error, "INVALID_BUSINESS_PROFILE");
});

test("08 extra approval field rejected", () => {
  const result = validateAutomaticRegistrationSubmit({
    ...valid(),
    approvalStatus: "APPROVED"
  });

  assert.equal(result.ok, false);
  assert.equal(result.error, "INVALID_REQUEST_FIELDS");
});

test("09 malformed authorization token rejected", () => {
  const result = validateAutomaticRegistrationSubmit(valid({
    bearerToken: "not-a-valid-token"
  }));

  assert.equal(result.ok, false);
  assert.equal(result.error, "INVALID_AUTHORIZATION_FORMAT");
});

test("10 legacy submit contract stays unchanged", () => {
  const input = valid();

  const legacy = validateRegistrationSubmit(input);

  assert.equal(legacy.ok, false);
  assert.equal(legacy.error, "INVALID_REQUEST_FIELDS");

  const {
    password,
    confirmPassword,
    ...legacyInput
  } = input;

  const acceptedLegacy = validateRegistrationSubmit(legacyInput);

  assert.equal(acceptedLegacy.ok, true);
});

test("11 password security module creates scrypt hash", async () => {
  const result = await prepareAutomaticOwnerPassword({
    password: PASSWORD,
    confirmPassword: PASSWORD
  });

  assert.equal(result.success, true);
  assert.equal(result.status, "PASSWORD_PREPARED");
  assert.match(result.passwordHash, /^scrypt\$v1\$/);
  assert.equal(result.passwordHash.includes(PASSWORD), false);
});

test("12 password security module rejects mismatch", async () => {
  const result = await prepareAutomaticOwnerPassword({
    password: PASSWORD,
    confirmPassword: "DifferentSecure#2026"
  });

  assert.equal(result.success, false);
  assert.equal(result.status, "PASSWORD_MISMATCH");
  assert.equal("passwordHash" in result, false);
});

test("13 validated request is not an authorization grant", () => {
  const result = validateAutomaticRegistrationSubmit(valid());

  assert.equal(result.ok, true);
  assert.equal("registrationCommitted" in result, false);
  assert.equal("subscriptionActive" in result, false);
  assert.equal("trialActive" in result, false);
});