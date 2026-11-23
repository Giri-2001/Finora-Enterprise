"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  ROUTE,
  MAX_BODY_BYTES,
  validateOtpVerifyInput,
  validateOtpVerifyTransport
} = require("./registrationOtpVerifyHttpContract");

const input = {
  registrationIntentId:
    "123e4567-e89b-42d3-a456-426614174000",
  email: "owner@gmail.com",
  challengeId:
    "123e4567-e89b-42d3-a456-426614174001",
  otpCode: "012345"
};

const token = "a".repeat(64);

const transport = {
  method: "POST",
  requestTarget: "/registration/otp/verify",
  contentType: "application/json",
  bodyBytes: 180,
  authorization: "Bearer " + token
};

test("01 valid OTP body accepted", () => {
  const result = validateOtpVerifyInput(input);

  assert.equal(result.ok, true);
  assert.deepEqual(result.value, input);
});

test("02 valid Authorization bearer accepted", () => {
  const result = validateOtpVerifyTransport(transport);

  assert.equal(result.ok, true);
  assert.equal(result.bearerToken, token);
});

test("03 OTP leading zeros preserved", () => {
  const result = validateOtpVerifyInput(input);

  assert.equal(result.value.otpCode, "012345");
});

test("04 invalid Gmail rejected", () => {
  const result = validateOtpVerifyInput({
    ...input,
    email: "owner@example.com"
  });

  assert.equal(result.ok, false);
  assert.equal(result.error, "INVALID_OTP_EMAIL");
});

test("05 invalid OTP format rejected", () => {
  for (const otpCode of [
    123456,
    "12345",
    "1234567",
    "12345a",
    "123456\n"
  ]) {
    const result = validateOtpVerifyInput({
      ...input,
      otpCode
    });

    assert.equal(result.ok, false);
  }
});

test("06 invalid UUID rejected", () => {
  const result = validateOtpVerifyInput({
    ...input,
    challengeId: "bad-challenge"
  });

  assert.equal(result.ok, false);
  assert.equal(
    result.error,
    "INVALID_OTP_IDENTIFIERS"
  );
});

test("07 unexpected JSON fields rejected", () => {
  const result = validateOtpVerifyInput({
    ...input,
    bearerToken: token
  });

  assert.equal(result.ok, false);
  assert.equal(result.error, "INVALID_OTP_FIELDS");
});

test("08 invalid body structures rejected", () => {
  for (const body of [null, [], "otp", 42]) {
    assert.equal(
      validateOtpVerifyInput(body).ok,
      false
    );
  }
});

test("09 query parameters forbidden", () => {
  const result = validateOtpVerifyTransport({
    ...transport,
    requestTarget:
      "/registration/otp/verify?otpCode=123456"
  });

  assert.equal(result.ok, false);
  assert.equal(result.error, "INVALID_OTP_ROUTE");
});

test("10 wrong method and content type blocked", () => {
  assert.equal(
    validateOtpVerifyTransport({
      ...transport,
      method: "GET"
    }).ok,
    false
  );

  assert.equal(
    validateOtpVerifyTransport({
      ...transport,
      contentType: "text/plain"
    }).ok,
    false
  );
});

test("11 body size boundaries enforced", () => {
  assert.equal(MAX_BODY_BYTES, 2048);

  for (const bodyBytes of [
    -1,
    0,
    2049,
    Number.POSITIVE_INFINITY
  ]) {
    assert.equal(
      validateOtpVerifyTransport({
        ...transport,
        bodyBytes
      }).ok,
      false
    );
  }
});

test("12 missing or malformed bearer rejected", () => {
  for (const authorization of [
    undefined,
    "",
    "Bearer invalid",
    "Basic " + token,
    "Bearer " + token + "\n"
  ]) {
    const result = validateOtpVerifyTransport({
      ...transport,
      authorization
    });

    assert.equal(result.ok, false);
    assert.equal(
      result.error,
      "INVALID_AUTHORIZATION"
    );

    assert.equal(
      JSON.stringify(result).includes(token),
      false
    );
  }
});