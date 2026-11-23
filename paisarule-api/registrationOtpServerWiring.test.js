"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(
  path.join(__dirname, "server.js"),
  "utf8"
);

test("01 OTP local flag required", () => {
  assert.match(
    source,
    /PAISARULE_REGISTRATION_OTP_LOCAL_ENABLED === "1"/
  );
});

test("02 localhost host required", () => {
  assert.match(
    source,
    /const otpLocalEnvironment =\s*HOST === "127\.0\.0\.1"/
  );
});

test("03 Railway project excluded", () => {
  assert.match(
    source,
    /const otpLocalEnvironment =[\s\S]*?!process\.env\.RAILWAY_PROJECT_ID;/
  );
});

test("04 pool and secrets required", () => {
  assert.match(
    source,
    /otpLocalRequested &&\s*otpLocalEnvironment &&\s*dbPool &&\s*otpSecretsReady &&\s*otpResendReady/
  );
});

test("05 send and verify use common gate", () => {
  assert.match(
    source,
    /createRegistrationOtpLocalSecurityGate\(\{[\s\S]*?sendRoute:[\s\S]*?verifyRoute:/
  );
});

test("06 disabled requests return 503", () => {
  assert.match(
    source,
    /if \(!registrationOtpLocalGate\) \{[\s\S]*?sendJson\(res, 503,[\s\S]*?OTP_LOCAL_DISABLED/
  );
});

test("07 OTP dispatch before GET-only guard", () => {
  const otp = source.indexOf(
    'pathname === "/registration/otp/send"'
  );
  const getGuard = source.indexOf(
    'if (req.method !== "GET")'
  );

  assert.ok(otp >= 0);
  assert.ok(getGuard > otp);
});

test("08 existing registration routes preserved", () => {
  for (const route of [
    "/registration/intents",
    "/registration/applications/submit"
  ]) {
    assert.ok(source.includes(route));
  }

  assert.match(
    source,
    /registrationIntentRoute\.handle\(req, res\)/
  );
  assert.match(
    source,
    /registrationSubmitRoute\.handle\(req, res\)/
  );
});

test("09 OTP handlers never bypass common gate", () => {
  assert.match(
    source,
    /await registrationOtpLocalGate\.handle\(req, res\)/
  );

  assert.doesNotMatch(
    source,
    /await\s+otpSendRoute\.handle\(req, res\)/
  );

  assert.doesNotMatch(
    source,
    /await\s+otpVerifyRoute\.handle\(req, res\)/
  );
});

test("10 listener binding unchanged", () => {
  assert.match(
    source,
    /server\.listen\(parsedPort, HOST,/
  );

  assert.match(
    source,
    /server\.requestTimeout = 10000;/
  );
});