"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  ROUTE,
  validateRegistrationIntentInput: validate,
  validateRegistrationIntentTransport: transport
} = require("./registrationIntentHttpContract");

function request(overrides = {}) {
  return {
    method: "POST",
    requestTarget: ROUTE,
    contentType: "application/json",
    bodyBytes: 40,
    ...overrides
  };
}

test("01 exact registration intent route", () => {
  assert.equal(ROUTE, "/registration/intents");
});

test("02 valid Gmail accepted", () => {
  const result = validate({ email: "owner@gmail.com" });
  assert.equal(result.ok, true);
  assert.equal(result.value.email, "owner@gmail.com");
});

test("03 Gmail normalized", () => {
  const result = validate({
    email: "  OWNER@GMAIL.COM  "
  });
  assert.equal(result.ok, true);
  assert.equal(result.value.email, "owner@gmail.com");
});

test("04 non Gmail addresses rejected", () => {
  for (const email of [
    "owner@example.com",
    "",
    null,
    "owner@gmail.com\nadmin",
    "bad address@gmail.com"
  ]) {
    assert.equal(validate({ email }).ok, false);
  }
});

test("05 extra authority fields rejected", () => {
  for (const field of [
    "approvalStatus",
    "businessId",
    "bearerToken",
    "tokenSecret",
    "role"
  ]) {
    assert.equal(
      validate({
        email: "owner@gmail.com",
        [field]: "admin"
      }).ok,
      false
    );
  }
});

test("06 missing and malformed body rejected", () => {
  for (const value of [
    null,
    undefined,
    [],
    {},
    "owner@gmail.com"
  ]) {
    assert.equal(validate(value).ok, false);
  }
});

test("07 POST and exact path required", () => {
  assert.equal(transport(request()).ok, true);
  assert.equal(
    transport(request({ method: "GET" })).ok,
    false
  );
  assert.equal(
    transport(request({
      requestTarget: ROUTE + "?admin=true"
    })).ok,
    false
  );
});

test("08 JSON content type required", () => {
  assert.equal(
    transport(request({
      contentType: "text/plain"
    })).ok,
    false
  );
  assert.equal(
    transport(request({
      contentType: "application/json; charset=utf-8"
    })).ok,
    true
  );
});

test("09 body byte bounds enforced", () => {
  for (const bytes of [0, 1, 1025, NaN, 12.5]) {
    assert.equal(
      transport(request({ bodyBytes: bytes })).ok,
      false
    );
  }

  assert.equal(
    transport(request({ bodyBytes: 1024 })).ok,
    true
  );
});

test("10 results frozen and no secrets", () => {
  const result = validate({
    email: "owner@gmail.com"
  });

  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.value), true);
  assert.deepEqual(
    Object.keys(result.value),
    ["email"]
  );

  const denied = validate({
    email: "owner@gmail.com",
    tokenSecret: "CONFIDENTIAL_VALUE"
  });

  assert.equal(denied.ok, false);
  assert.equal(
    JSON.stringify(denied).includes(
      "CONFIDENTIAL_VALUE"
    ),
    false
  );
});