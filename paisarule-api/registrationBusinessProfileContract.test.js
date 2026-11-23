"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  validateRegistrationBusinessProfile: check
} = require("./registrationBusinessProfileContract");

function valid(overrides = {}) {
  return {
    businessName: "Sri Lakshmi Finance",
    branchArea: "Piler Branch",
    ownerName: "Test Owner",
    whatsapp: "9876543210",
    username: "testbranch1",
    ...overrides
  };
}

test("01 valid owner profile", () => {
  const result = check(valid());
  assert.equal(result.ok, true);
  assert.equal(result.value.username, "testbranch1");
});

test("02 trims and normalizes names", () => {
  const result = check(valid({
    businessName: "  Sri   Lakshmi Finance  ",
    branchArea: "  Piler   Branch ",
    ownerName: "  Test   Owner "
  }));

  assert.equal(result.ok, true);
  assert.equal(result.value.businessName, "Sri Lakshmi Finance");
  assert.equal(result.value.branchArea, "Piler Branch");
  assert.equal(result.value.ownerName, "Test Owner");
});

test("03 missing business name rejected", () => {
  assert.equal(check(valid({ businessName: "" })).ok, false);
});

test("04 long business name rejected", () => {
  assert.equal(
    check(valid({ businessName: "A".repeat(101) })).ok,
    false
  );
});

test("05 missing branch rejected", () => {
  assert.equal(check(valid({ branchArea: "" })).ok, false);
});

test("06 missing owner rejected", () => {
  assert.equal(check(valid({ ownerName: "" })).ok, false);
});

test("07 invalid Indian WhatsApp rejected", () => {
  for (const whatsapp of [
    "1234567890", "98765", "+919876543210", null
  ]) {
    assert.equal(check(valid({ whatsapp })).ok, false);
  }
});

test("08 valid username accepted", () => {
  assert.equal(check(valid({ username: "branch_01" })).ok, true);
});

test("09 invalid username rejected", () => {
  for (const username of [
    "abc", "1branch", "TestBranch1",
    "test-branch", "a".repeat(25), null
  ]) {
    assert.equal(check(valid({ username })).ok, false);
  }
});

test("10 unexpected approval field rejected", () => {
  assert.equal(
    check(valid({ approvalStatus: "APPROVED" })).ok,
    false
  );
});

test("11 password and secrets not accepted", () => {
  assert.equal(
    check(valid({ password: "example" })).ok,
    false
  );
});

test("12 immutable sanitized result", () => {
  const result = check(valid());

  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.value), true);
  assert.equal(JSON.stringify(result).includes("password"), false);
});