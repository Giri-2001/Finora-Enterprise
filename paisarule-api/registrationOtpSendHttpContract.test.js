"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  ROUTE,
  MAX_BODY_BYTES,
  validateOtpSendInput,
  validateOtpSendTransport
} = require("./registrationOtpSendHttpContract");

const input = {
  registrationIntentId:
    "123e4567-e89b-42d3-a456-426614174000",
  email: "owner@gmail.com"
};

const token = "a".repeat(64);

const transport = {
  method: "POST",
  requestTarget: "/registration/otp/send",
  contentType: "application/json",
  bodyBytes: 120,
  authorization: "Bearer " + token
};

test("01 valid send input accepted", () => {
  const result = validateOtpSendInput(input);

  assert.equal(result.ok, true);
  assert.deepEqual(result.value, input);
  assert.equal(Object.isFrozen(result.value), true);
});

test("02 exact POST transport accepted", () => {
  const result = validateOtpSendTransport(transport);

  assert.equal(result.ok, true);
  assert.equal(result.bearerToken, token);
});

test("03 normalized Gmail and UUID", () => {
  const result = validateOtpSendInput({
    registrationIntentId:
      input.registrationIntentId.toUpperCase(),
    email: "OWNER@GMAIL.COM"
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.value, input);
});

test("04 non Gmail rejected", () => {
  const result = validateOtpSendInput({
    ...input,
    email: "owner@example.com"
  });

  assert.equal(result.ok, false);
  assert.equal(
    result.error,
    "INVALID_OTP_SEND_EMAIL"
  );
});

test("05 malformed UUID rejected", () => {
  for (const registrationIntentId of [
    "",
    "not-a-uuid",
    "123e4567-e89b-02d3-a456-426614174000"
  ]) {
    assert.equal(
      validateOtpSendInput({
        ...input,
        registrationIntentId
      }).ok,
      false
    );
  }
});

test("06 client supplied OTP or IP rejected", () => {
  for (const addition of [
    { otpCode: "123456" },
    { trustedIp: "127.0.0.1" },
    { bearerToken: token },
    { sender: "noreply@paisarule.com" }
  ]) {
    const result = validateOtpSendInput({
      ...input,
      ...addition
    });

    assert.equal(result.ok, false);
    assert.equal(
      result.error,
      "INVALID_OTP_SEND_FIELDS"
    );
  }
});

test("07 malformed body rejected", () => {
  for (const body of [
    null, [], "invalid", 42,
    Object.create(null)
  ]) {
    assert.equal(
      validateOtpSendInput(body).ok,
      false
    );
  }
});

test("08 query string blocked", () => {
  const result = validateOtpSendTransport({
    ...transport,
    requestTarget:
      "/registration/otp/send?email=owner@gmail.com"
  });

  assert.equal(result.ok, false);
  assert.equal(
    result.error,
    "INVALID_OTP_SEND_ROUTE"
  );
});

test("09 wrong method rejected", () => {
  for (const method of [
    "GET", "PUT", "DELETE"
  ]) {
    assert.equal(
      validateOtpSendTransport({
        ...transport,
        method
      }).ok,
      false
    );
  }
});

test("10 content type restricted", () => {
  for (const contentType of [
    "text/plain",
    "application/x-www-form-urlencoded",
    "application/json; charset=utf-8; extra=yes"
  ]) {
    assert.equal(
      validateOtpSendTransport({
        ...transport,
        contentType
      }).ok,
      false
    );
  }
});

test("11 body size enforced", () => {
  assert.equal(MAX_BODY_BYTES, 1024);

  assert.equal(
    validateOtpSendTransport({
      ...transport,
      bodyBytes: 1024
    }).ok,
    true
  );

  for (const bodyBytes of [
    0, 1, 1025, -1, NaN, Infinity
  ]) {
    assert.equal(
      validateOtpSendTransport({
        ...transport,
        bodyBytes
      }).ok,
      false
    );
  }
});

test("12 bearer malformed or leaked blocked", () => {
  for (const authorization of [
    undefined,
    "",
    "Basic " + token,
    "Bearer invalid",
    "Bearer " + token + "\n"
  ]) {
    const result = validateOtpSendTransport({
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