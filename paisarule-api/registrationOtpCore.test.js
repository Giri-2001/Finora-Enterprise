"use strict";

const assert = require("node:assert/strict");
const {
  OTP_VALIDITY_MS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_MAX_ATTEMPTS,
  createOtp,
  verifyOtp,
  canResend
} = require("./registrationOtpCore");

const secret = "test-only-paisarule-secret-" + "x".repeat(40);
const now = 1000000000;

let total = 0;
let failed = 0;

function check(name, fn) {
  total++;
  try {
    fn();
    console.log("PASS: " + name);
  } catch (error) {
    failed++;
    console.error("FAIL: " + name);
    console.error(error.message);
  }
}

const created = createOtp({
  email: "  TESTOWNER@gmail.com  ",
  secret,
  now
});

check("OTP validity exactly 10 minutes", () => {
  assert.equal(OTP_VALIDITY_MS, 600000);
  assert.equal(created.record.expiresAt, now + 600000);
});

check("Resend cooldown exactly 60 seconds", () => {
  assert.equal(OTP_RESEND_COOLDOWN_MS, 60000);
  assert.equal(created.record.resendAfter, now + 60000);
});

check("Six-digit cryptographic OTP", () => {
  assert.match(created.code, /^[0-9]{6}$/);
  assert.equal(created.record.code, undefined);
});

check("Gmail address normalized", () => {
  assert.equal(created.record.email, "testowner@gmail.com");
});

check("OTP hash not plaintext", () => {
  assert.notEqual(created.record.codeDigest, created.code);
  assert.match(created.record.codeDigest, /^[a-f0-9]{64}$/);
});

check("Verification before expiry", () => {
  const result = verifyOtp({
    record: created.record,
    code: created.code,
    secret,
    now: now + 599999
  });
  assert.equal(result.status, "VERIFIED");
  assert.equal(result.record.consumed, true);
});

check("OTP expires at exactly 10 minutes", () => {
  const result = verifyOtp({
    record: created.record,
    code: created.code,
    secret,
    now: now + 600000
  });
  assert.equal(result.status, "EXPIRED");
});

check("OTP cannot be replayed", () => {
  const first = verifyOtp({
    record: created.record,
    code: created.code,
    secret,
    now
  });
  const second = verifyOtp({
    record: first.record,
    code: created.code,
    secret,
    now: now + 1
  });
  assert.equal(second.status, "ALREADY_USED");
});

check("Five incorrect attempts lock OTP", () => {
  assert.equal(OTP_MAX_ATTEMPTS, 5);
  let record = created.record;
  for (let i = 0; i < 5; i++) {
    const result = verifyOtp({
      record,
      code: "INVALID",
      secret,
      now
    });
    record = result.record;
  }
  assert.equal(record.attempts, 5);
  assert.equal(
    verifyOtp({
      record,
      code: created.code,
      secret,
      now
    }).status,
    "LOCKED"
  );
});

check("Resend prohibited during cooldown", () => {
  assert.equal(canResend(created.record, now + 59999), false);
  assert.equal(canResend(created.record, now + 60000), true);
});

check("Weak secret rejected", () => {
  assert.throws(() => createOtp({
    email: "owner@gmail.com",
    secret: "weak",
    now
  }));
});

check("Non-Gmail address rejected", () => {
  assert.throws(() => createOtp({
    email: "owner@example.com",
    secret,
    now
  }));
});

console.log("");
console.log("TOTAL_TESTS=" + total);
console.log("FAILED_TESTS=" + failed);
console.log("OTP_CORE_RESULT=" + (failed === 0 ? "PASS" : "FAIL"));

if (failed > 0) {
  process.exitCode = 1;
}