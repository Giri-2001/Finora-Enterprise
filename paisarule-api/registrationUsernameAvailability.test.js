"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  normalizeUsername,
  validateUsername,
  createUsernameAvailabilityService,
  USERNAME_LOOKUP_SQL
} = require("./registrationUsernameAvailability");

function makeService(value) {
  return createUsernameAvailabilityService({
    existsByUsername: async () => value
  });
}

test("01 lowercase normalization", () => {
  assert.equal(
    normalizeUsername("  Owner_01  "),
    "owner_01"
  );
});

test("02 reject non-string username", () => {
  assert.equal(
    validateUsername(null).valid,
    false
  );
});

test("03 reject short username", () => {
  assert.equal(
    validateUsername("abc").valid,
    false
  );
});

test("04 reject invalid characters", () => {
  assert.equal(
    validateUsername("owner@123").valid,
    false
  );
});

test("05 reject leading digit", () => {
  assert.equal(
    validateUsername("1owner").valid,
    false
  );
});

test("06 reject overlong username", () => {
  assert.equal(
    validateUsername("a".repeat(25)).valid,
    false
  );
});

test("07 valid username accepted", () => {
  assert.equal(
    validateUsername("owner_01").valid,
    true
  );
});

test("08 admin username reserved", () => {
  assert.equal(
    validateUsername("admin").reason,
    "RESERVED_USERNAME"
  );
});

test("09 brand username reserved", () => {
  assert.equal(
    validateUsername("PAISARULE").reason,
    "RESERVED_USERNAME"
  );
});

test("10 available username", async () => {
  const result = await makeService(false)
    .checkAvailability("owner_01");

  assert.equal(result.available, true);
  assert.equal(result.username, "owner_01");
});

test("11 existing username unavailable", async () => {
  const result = await makeService(true)
    .checkAvailability("owner_01");

  assert.equal(result.available, false);
  assert.equal(
    result.reason,
    "USERNAME_UNAVAILABLE"
  );
});

test("12 repository error fails closed", async () => {
  const service = createUsernameAvailabilityService({
    existsByUsername: async () => {
      throw new Error("PRIVATE_DATABASE_ERROR");
    }
  });

  const result = await service.checkAvailability(
    "owner_01"
  );

  assert.equal(result.available, false);
  assert.equal(
    result.reason,
    "AVAILABILITY_CHECK_UNAVAILABLE"
  );
  assert.equal(
    JSON.stringify(result).includes("PRIVATE_DATABASE"),
    false
  );
});

test("13 malformed repository result denied", async () => {
  const result = await makeService(undefined)
    .checkAvailability("owner_01");

  assert.equal(result.available, false);
});

test("14 invalid username never reaches DB", async () => {
  let calls = 0;

  const service = createUsernameAvailabilityService({
    existsByUsername: async () => {
      calls++;
      return false;
    }
  });

  const result = await service.checkAvailability(
    "bad username"
  );

  assert.equal(result.available, false);
  assert.equal(calls, 0);
});

test("15 repository receives normalized name", async () => {
  let received = null;

  const service = createUsernameAvailabilityService({
    existsByUsername: async username => {
      received = username;
      return false;
    }
  });

  await service.checkAvailability("  OWNER_01  ");

  assert.equal(received, "owner_01");
});

test("16 PostgreSQL lookup is parameterized", () => {
  assert.match(USERNAME_LOOKUP_SQL, /\$1/);
  assert.match(
    USERNAME_LOOKUP_SQL,
    /paisarule_owner_username_reservations/
  );
});

test("17 trusted repository required", () => {
  assert.throws(
    () => createUsernameAvailabilityService({}),
    { message: "TRUSTED_USERNAME_REPOSITORY_REQUIRED" }
  );
});