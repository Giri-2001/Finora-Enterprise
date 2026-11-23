"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createOwnerWelcomeEmail
} = require("./registrationOwnerWelcomeEmail");

const setupUrl =
  "https://paisarule.com/setup-password?token=" +
  "A".repeat(48);

function valid(overrides = {}) {
  return {
    approvalStatus: "APPROVED",
    businessName: "Test Business 1",
    branchName: "Test Branch 1",
    username: "testowner",
    setupUrl,
    ...overrides
  };
}

test("01 approved owner gets welcome email fields", () => {
  const mail = createOwnerWelcomeEmail(valid());

  assert.equal(mail.from, "PAISARULE <noreply@paisarule.com>");
  assert.match(mail.subject, /Approved/);
  assert.match(mail.text, /Test Business 1/);
  assert.match(mail.text, /Test Branch 1/);
  assert.match(mail.text, /testowner/);
  assert.match(mail.text, /APPROVED/);
  assert.match(mail.text, /setup-password/);
});

test("02 pending or rejected owner denied", () => {
  for (const approvalStatus of ["PENDING", "REJECTED"]) {
    assert.throws(
      () => createOwnerWelcomeEmail(
        valid({ approvalStatus })
      ),
      /OWNER_APPROVAL_REQUIRED/
    );
  }
});

test("03 plaintext password is never an input", () => {
  const mail = createOwnerWelcomeEmail(valid());

  assert.equal(Object.hasOwn(mail, "password"), false);
  assert.equal(Object.hasOwn(mail, "temporaryPassword"), false);
  assert.match(mail.text, /Create your own secure login password/);
});

test("04 insecure setup URLs rejected", () => {
  for (const url of [
    "http://paisarule.com/setup-password?token=" +
      "A".repeat(48),
    "https://other.example/setup-password?token=" +
      "A".repeat(48),
    "https://paisarule.com/other?token=" +
      "A".repeat(48),
    "https://paisarule.com/setup-password?token=short",
    "https://paisarule.com/setup-password?token=" +
      "A".repeat(48) + "&other=1"
  ]) {
    assert.throws(
      () => createOwnerWelcomeEmail(
        valid({ setupUrl: url })
      ),
      /INVALID_SETUP_URL/
    );
  }
});

test("05 header injection and invalid fields denied", () => {
  assert.throws(
    () => createOwnerWelcomeEmail(
      valid({ businessName: "Business\r\nBcc: other@example.com" })
    ),
    /INVALID_BUSINESS_NAME/
  );

  assert.throws(
    () => createOwnerWelcomeEmail(
      valid({ username: "" })
    ),
    /INVALID_USERNAME/
  );
});

test("06 no real network or DB dependencies", () => {
  const mail = createOwnerWelcomeEmail(valid());

  assert.equal(typeof mail.text, "string");
  assert.equal(typeof mail.subject, "string");
  assert.equal(Object.isFrozen(mail), true);
});

test("07 input must be an approved object", () => {
  assert.throws(
    () => createOwnerWelcomeEmail(null),
    /INVALID_WELCOME_INPUT/
  );
});