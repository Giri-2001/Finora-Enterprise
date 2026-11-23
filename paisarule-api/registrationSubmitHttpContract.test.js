"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  ROUTE,
  validateRegistrationSubmit,
  validateRegistrationSubmitTransport
} = require("./registrationSubmitHttpContract");

const ID1 = "123e4567-e89b-42d3-a456-426614174000";
const ID2 = "123e4567-e89b-42d3-a456-426614174001";

function valid(overrides = {}) {
  return {
    registrationIntentId: ID1,
    email: "owner@gmail.com",
    challengeId: ID2,
    profile: {
      businessName: "Sri Lakshmi Finance",
      branchArea: "Piler Branch",
      ownerName: "Test Owner",
      whatsapp: "9876543210",
      username: "testbranch1"
    },
    bearerToken: "a".repeat(64),
    ...overrides
  };
}

function transport(overrides = {}) {
  return {
    method: "POST",
    requestTarget: ROUTE,
    contentType: "application/json",
    bodyBytes: 512,
    ...overrides
  };
}

test("01 expected submit route", () => {
  assert.equal(
    ROUTE,
    "/registration/applications/submit"
  );
});

test("02 valid submission input", () => {
  const result = validateRegistrationSubmit(valid());
  assert.equal(result.ok, true);
  assert.equal(result.value.email, "owner@gmail.com");
});

test("03 Gmail normalization", () => {
  const result = validateRegistrationSubmit(
    valid({ email: " OWNER@GMAIL.COM " })
  );

  assert.equal(result.ok, true);
  assert.equal(result.value.email, "owner@gmail.com");
});

test("04 invalid Gmail rejected", () => {
  for (const email of [
    "",
    "owner@example.com",
    "invalid",
    null
  ]) {
    assert.equal(
      validateRegistrationSubmit(valid({ email })).ok,
      false
    );
  }
});

test("05 invalid intent rejected", () => {
  assert.equal(
    validateRegistrationSubmit(
      valid({ registrationIntentId: "not-a-uuid" })
    ).ok,
    false
  );
});

test("06 invalid OTP challenge rejected", () => {
  assert.equal(
    validateRegistrationSubmit(
      valid({ challengeId: "" })
    ).ok,
    false
  );
});

test("07 invalid bearer format rejected", () => {
  for (const bearerToken of [
    "",
    null,
    "short",
    "z".repeat(64)
  ]) {
    assert.equal(
      validateRegistrationSubmit(
        valid({ bearerToken })
      ).ok,
      false
    );
  }
});

test("08 unexpected fields rejected", () => {
  assert.equal(
    validateRegistrationSubmit(
      valid({ approvalStatus: "APPROVED" })
    ).ok,
    false
  );
});

test("09 no password or owner authority accepted", () => {
  assert.equal(
    validateRegistrationSubmit(
      valid({ password: "example" })
    ).ok,
    false
  );
});

test("10 POST required", () => {
  assert.equal(
    validateRegistrationSubmitTransport(
      transport({ method: "GET" })
    ).ok,
    false
  );
});

test("11 exact route required", () => {
  assert.equal(
    validateRegistrationSubmitTransport(
      transport({
        requestTarget: ROUTE + "?admin=true"
      })
    ).ok,
    false
  );
});

test("12 JSON content type required", () => {
  assert.equal(
    validateRegistrationSubmitTransport(
      transport({ contentType: "text/plain" })
    ).ok,
    false
  );
});

test("13 oversized body rejected", () => {
  assert.equal(
    validateRegistrationSubmitTransport(
      transport({ bodyBytes: 8193 })
    ).ok,
    false
  );
});

test("14 transport input valid", () => {
  assert.equal(
    validateRegistrationSubmitTransport(
      transport()
    ).ok,
    true
  );
});

test("15 results immutable", () => {
  const result = validateRegistrationSubmit(valid());

  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.value), true);
});

test("16 sensitive token not returned on error", () => {
  const secret = "b".repeat(64);

  const result = validateRegistrationSubmit(
    valid({
      bearerToken: secret,
      challengeId: "invalid"
    })
  );

  assert.equal(result.ok, false);
  assert.equal(JSON.stringify(result).includes(secret), false);
});

test("17 missing profile rejected", () => {
  const body = valid();
  delete body.profile;

  const result = validateRegistrationSubmit(body);

  assert.equal(result.ok, false);
  assert.equal(result.error, "INVALID_REQUEST_FIELDS");
});

test("18 invalid business profile rejected", () => {
  const result = validateRegistrationSubmit(
    valid({
      profile: {
        businessName: "Sri Lakshmi Finance",
        branchArea: "Piler Branch",
        ownerName: "Test Owner",
        whatsapp: "1234567890",
        username: "testbranch1"
      }
    })
  );

  assert.equal(result.ok, false);
  assert.equal(result.error, "INVALID_BUSINESS_PROFILE");
});

test("19 validated profile forwarded and frozen", () => {
  const result = validateRegistrationSubmit(valid({
    profile: {
      businessName: "  Sri   Lakshmi Finance  ",
      branchArea: "Piler Branch",
      ownerName: "Test Owner",
      whatsapp: "9876543210",
      username: "testbranch1"
    }
  }));

  assert.equal(result.ok, true);
  assert.equal(
    result.value.profile.businessName,
    "Sri Lakshmi Finance"
  );
  assert.equal(Object.isFrozen(result.value.profile), true);
});