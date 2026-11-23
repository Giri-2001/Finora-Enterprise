"use strict";

const assert = require("node:assert/strict");
const {
  LIMITS,
  DELIVERY,
  evaluateOtpRequest,
  updateDeliveryState,
  publicDeliveryResult
} = require("./registrationOtpDeliveryPolicy");

let total = 0;
let failed = 0;
const now = 1800000000000;

function check(name, fn) {
  total++;

  try {
    fn();
    console.log("PASS: " + name);
  } catch (error) {
    failed++;
    console.error("FAIL: " + name + " - " + error.message);
  }
}

function evaluate(gmailRequests = [], ipRequests = []) {
  return evaluateOtpRequest({ gmailRequests, ipRequests, now });
}

check("Gmail hourly limit is 5", () => {
  assert.equal(LIMITS.gmailHour, 5);
});

check("Gmail daily limit is 12", () => {
  assert.equal(LIMITS.gmailDay, 12);
});

check("IP hourly limit is 20", () => {
  assert.equal(LIMITS.ipHour, 20);
});

check("First OTP request allowed", () => {
  assert.equal(evaluate().allowed, true);
});

check("Fifth Gmail request allowed", () => {
  assert.equal(
    evaluate(Array(4).fill(now - 1000)).allowed,
    true
  );
});

check("Sixth Gmail request blocked", () => {
  assert.equal(
    evaluate(Array(5).fill(now - 1000)).reason,
    "GMAIL_HOURLY_LIMIT"
  );
});

check("Daily Gmail limit enforced", () => {
  const times = Array(12).fill(now - 7200000);

  assert.equal(
    evaluate(times).reason,
    "GMAIL_DAILY_LIMIT"
  );
});

check("IP hourly limit enforced", () => {
  assert.equal(
    evaluate([], Array(20).fill(now - 1000)).reason,
    "IP_HOURLY_LIMIT"
  );
});

check("One-hour window boundary expires", () => {
  assert.equal(
    evaluate(Array(5).fill(now - 3600000)).allowed,
    true
  );
});

check("Reject future timestamps", () => {
  assert.throws(() => evaluate([now + 1]));
});

check("Successful provider response marks SENT", () => {
  const r = updateDeliveryState({
    current: DELIVERY.PENDING,
    challengeId: "challenge-1",
    responseChallengeId: "challenge-1",
    succeeded: true
  });

  assert.equal(r.status, DELIVERY.SENT);
});

check("Failed provider response marks FAILED", () => {
  const r = updateDeliveryState({
    current: DELIVERY.PENDING,
    challengeId: "challenge-1",
    responseChallengeId: "challenge-1",
    succeeded: false
  });

  assert.equal(r.status, DELIVERY.FAILED);
});

check("Stale provider response cannot mark SENT", () => {
  const r = updateDeliveryState({
    current: DELIVERY.PENDING,
    challengeId: "challenge-2",
    responseChallengeId: "challenge-1",
    succeeded: true
  });

  assert.equal(r.status, "STALE_DELIVERY_RESPONSE");
});

check("Finalized delivery cannot be overwritten", () => {
  const r = updateDeliveryState({
    current: DELIVERY.FAILED,
    challengeId: "challenge-1",
    responseChallengeId: "challenge-1",
    succeeded: true
  });

  assert.equal(r.status, "ALREADY_FINALIZED");
});

check("Public response never exposes OTP", () => {
  const r = publicDeliveryResult(DELIVERY.SENT);

  assert.equal(r.status, "OTP_SENT");
  assert.equal(r.expiresInSeconds, 600);
  assert.equal(Object.hasOwn(r, "otpCode"), false);
});

check("Failed delivery not reported as sent", () => {
  const r = publicDeliveryResult(DELIVERY.FAILED);

  assert.equal(r.success, false);
  assert.equal(r.status, "DELIVERY_UNAVAILABLE");
});

console.log("");
console.log("TOTAL_TESTS=" + total);
console.log("FAILED_TESTS=" + failed);
console.log(
  "DELIVERY_POLICY_RESULT=" +
  (failed === 0 ? "PASS" : "FAIL")
);

if (failed > 0) {
  process.exitCode = 1;
}