"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  hashOwnerPassword,
  verifyOwnerPassword
} = require("./ownerPasswordSecurity");

const SAMPLE = "TestOwner_Secure#2026";

test("01 password creates scrypt hash", async () => {
  const hash = await hashOwnerPassword(SAMPLE);

  assert.match(hash, /^scrypt\$v1\$16384\$8\$1\$/);
  assert.equal(hash.includes(SAMPLE), false);
  assert.ok(hash.length < 512);
});

test("02 correct password verifies", async () => {
  const hash = await hashOwnerPassword(SAMPLE);

  assert.equal(
    await verifyOwnerPassword(SAMPLE, hash),
    true
  );
});

test("03 incorrect password is denied", async () => {
  const hash = await hashOwnerPassword(SAMPLE);

  assert.equal(
    await verifyOwnerPassword("OtherSecure#2026", hash),
    false
  );
});

test("04 identical passwords produce different salts", async () => {
  const first = await hashOwnerPassword(SAMPLE);
  const second = await hashOwnerPassword(SAMPLE);

  assert.notEqual(first, second);

  assert.equal(
    await verifyOwnerPassword(SAMPLE, first),
    true
  );

  assert.equal(
    await verifyOwnerPassword(SAMPLE, second),
    true
  );
});

test("05 short passwords are rejected", async () => {
  await assert.rejects(
    hashOwnerPassword("short"),
    /INVALID_OWNER_PASSWORD/
  );
});

test("06 malformed stored hashes are denied", async () => {
  for (const stored of [
    "",
    "plaintext",
    "bcrypt$legacy",
    "scrypt$v1$999999999$8$1$aaa$bbb",
    "$".repeat(20),
    "x".repeat(600)
  ]) {
    assert.equal(
      await verifyOwnerPassword(SAMPLE, stored),
      false
    );
  }
});

test("07 control characters are rejected", async () => {
  await assert.rejects(
    hashOwnerPassword("SecurePassword\n123"),
    /INVALID_OWNER_PASSWORD/
  );
});

test("08 Unicode password supports verification", async () => {
  const password = "Owner#2026_తెలుగు";
  const hash = await hashOwnerPassword(password);

  assert.equal(
    await verifyOwnerPassword(password, hash),
    true
  );
});

test("09 verification rejects invalid input", async () => {
  assert.equal(
    await verifyOwnerPassword(null, null),
    false
  );

  assert.equal(
    await verifyOwnerPassword("short", "bad"),
    false
  );
});