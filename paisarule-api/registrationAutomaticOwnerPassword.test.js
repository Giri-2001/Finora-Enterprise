"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  prepareAutomaticOwnerPassword
} = require("./registrationAutomaticOwnerPassword");

const {
  verifyOwnerPassword
} = require("./ownerPasswordSecurity");

const PASSWORD = "ExampleSecure#2026";

test("matching password produces valid scrypt hash", async () => {
  const result = await prepareAutomaticOwnerPassword({
    password: PASSWORD,
    confirmPassword: PASSWORD
  });

  assert.equal(result.success, true);
  assert.equal(result.status, "PASSWORD_PREPARED");

  assert.equal(
    typeof result.passwordHash,
    "string"
  );

  assert.equal(
    result.passwordHash.startsWith("scrypt$v1$"),
    true
  );

  assert.equal(
    result.passwordHash.includes(PASSWORD),
    false
  );

  assert.equal(
    await verifyOwnerPassword(
      PASSWORD,
      result.passwordHash
    ),
    true
  );

  assert.equal(
    await verifyOwnerPassword(
      "IncorrectPassword#2026",
      result.passwordHash
    ),
    false
  );
});

test("confirmation mismatch is rejected", async () => {
  const result = await prepareAutomaticOwnerPassword({
    password: PASSWORD,
    confirmPassword: "DifferentPassword#2026"
  });

  assert.deepEqual(result, {
    success: false,
    status: "PASSWORD_MISMATCH"
  });
});

test("short password is rejected", async () => {
  const result = await prepareAutomaticOwnerPassword({
    password: "short",
    confirmPassword: "short"
  });

  assert.deepEqual(result, {
    success: false,
    status: "INVALID_PASSWORD"
  });
});

test("missing password is rejected", async () => {
  const result = await prepareAutomaticOwnerPassword({});

  assert.deepEqual(result, {
    success: false,
    status: "INVALID_PASSWORD"
  });
});

test("valid password receives a unique salted hash", async () => {
  const first = await prepareAutomaticOwnerPassword({
    password: PASSWORD,
    confirmPassword: PASSWORD
  });

  const second = await prepareAutomaticOwnerPassword({
    password: PASSWORD,
    confirmPassword: PASSWORD
  });

  assert.equal(first.success, true);
  assert.equal(second.success, true);

  assert.notEqual(
    first.passwordHash,
    second.passwordHash
  );
});

test("plaintext password is not returned", async () => {
  const result = await prepareAutomaticOwnerPassword({
    password: PASSWORD,
    confirmPassword: PASSWORD
  });

  assert.equal(
    Object.hasOwn(result, "password"),
    false
  );

  assert.equal(
    Object.hasOwn(result, "confirmPassword"),
    false
  );

  assert.equal(
    Object.isFrozen(result),
    true
  );
});