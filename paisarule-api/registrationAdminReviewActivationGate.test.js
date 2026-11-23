"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  isIsolatedReviewStartupAllowed
} = require("./registrationAdminReviewActivationGate");

const NAMES = [
  "HOST",
  "PORT",
  "DATABASE_URL",
  "LOCALAPPDATA",
  "PAISARULE_REGISTRATION_ADMIN_LOCAL_TOKEN",
  "PAISARULE_REGISTRATION_ADMIN_REVIEW_ENABLED",
  "RAILWAY_PROJECT_ID",
  "RAILWAY_ENVIRONMENT_ID",
  "RAILWAY_SERVICE_ID",
  "CI"
];

const original = Object.fromEntries(
  NAMES.map((name) => [name, process.env[name]])
);

function safeEnvironment() {
  for (const name of NAMES) {
    delete process.env[name];
  }

  process.env.HOST = "127.0.0.1";
  process.env.PORT = "55440";
  process.env.LOCALAPPDATA =
    "C:\\Users\\hp\\AppData\\Local";

  process.env.PAISARULE_REGISTRATION_ADMIN_LOCAL_TOKEN =
    "A".repeat(64);

  process.env.PAISARULE_REGISTRATION_ADMIN_REVIEW_ENABLED =
    "1";

  process.env.DATABASE_URL =
    "postgresql://paisarule_schema_admin:" +
    "unit-test-password@127.0.0.1:55438/" +
    "paisarule_registration_schema_test";
}

function restore() {
  for (const name of NAMES) {
    if (original[name] === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = original[name];
    }
  }
}

test.after(restore);

test("01 isolated configuration only on Windows", () => {
  safeEnvironment();

  assert.equal(
    isIsolatedReviewStartupAllowed(),
    process.platform === "win32"
  );
});

test("02 feature flag absent fails closed", () => {
  safeEnvironment();
  delete process.env.PAISARULE_REGISTRATION_ADMIN_REVIEW_ENABLED;

  assert.equal(isIsolatedReviewStartupAllowed(), false);
});

test("03 wrong API port denied", () => {
  safeEnvironment();
  process.env.PORT = "55439";

  assert.equal(isIsolatedReviewStartupAllowed(), false);
});

test("04 public bind denied", () => {
  safeEnvironment();
  process.env.HOST = "0.0.0.0";

  assert.equal(isIsolatedReviewStartupAllowed(), false);
});

test("05 production database URL denied", () => {
  safeEnvironment();

  process.env.DATABASE_URL =
    "postgresql://paisarule_schema_admin:" +
    "password@127.0.0.1:55438/production";

  assert.equal(isIsolatedReviewStartupAllowed(), false);
});

test("06 unexpected database host and port denied", () => {
  safeEnvironment();

  process.env.DATABASE_URL =
    "postgresql://paisarule_schema_admin:" +
    "password@db.example.com:5432/" +
    "paisarule_registration_schema_test";

  assert.equal(isIsolatedReviewStartupAllowed(), false);
});

test("07 unexpected database role denied", () => {
  safeEnvironment();

  process.env.DATABASE_URL =
    "postgresql://production_admin:" +
    "password@127.0.0.1:55438/" +
    "paisarule_registration_schema_test";

  assert.equal(isIsolatedReviewStartupAllowed(), false);
});

test("08 Railway environments denied", () => {
  for (const variable of [
    "RAILWAY_PROJECT_ID",
    "RAILWAY_ENVIRONMENT_ID",
    "RAILWAY_SERVICE_ID"
  ]) {
    safeEnvironment();
    process.env[variable] = "railway-test";

    assert.equal(isIsolatedReviewStartupAllowed(), false);
  }
});

test("09 weak Admin token denied", () => {
  safeEnvironment();

  process.env.PAISARULE_REGISTRATION_ADMIN_LOCAL_TOKEN =
    "weak";

  assert.equal(isIsolatedReviewStartupAllowed(), false);
});

test("10 URL query overrides denied", () => {
  safeEnvironment();

  process.env.DATABASE_URL +=
    "?sslmode=require";

  assert.equal(isIsolatedReviewStartupAllowed(), false);
});

test("11 missing isolated configuration denied", () => {
  safeEnvironment();
  delete process.env.DATABASE_URL;

  assert.equal(isIsolatedReviewStartupAllowed(), false);
});

test("12 missing LOCALAPPDATA denied", () => {
  safeEnvironment();
  delete process.env.LOCALAPPDATA;

  assert.equal(isIsolatedReviewStartupAllowed(), false);
});