"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  mapVerifiedMasterAdmin,
  createRegistrationCloudAdminAuthenticator
} = require("./registrationCloudAdminPrincipal");

const ID = "123e4567-e89b-42d3-a456-426614174000";

function master(overrides = {}) {
  return {
    role: "MASTER_ADMIN",
    adminId: "paisarule-master-admin",
    active: true,
    stepUpVerified: true,
    sessionId: ID,
    ...overrides
  };
}

test("01 verified Master Admin maps correctly", () => {
  assert.deepEqual(mapVerifiedMasterAdmin(master()), {
    authenticated: true,
    role: "PAISARULE_ADMIN",
    canReviewRegistrations: true,
    reviewerId: "paisarule-master-admin"
  });
});

test("02 Owner identity rejected", () => {
  assert.equal(mapVerifiedMasterAdmin(
    master({ role: "OWNER" })), null);
});

test("03 incorrect Admin ID rejected", () => {
  assert.equal(mapVerifiedMasterAdmin(
    master({ adminId: "other-admin" })), null);
});

test("04 inactive session rejected", () => {
  assert.equal(mapVerifiedMasterAdmin(
    master({ active: false })), null);
});

test("05 missing MFA rejected", () => {
  assert.equal(mapVerifiedMasterAdmin(
    master({ stepUpVerified: false })), null);
});

test("06 invalid session ID rejected", () => {
  assert.equal(mapVerifiedMasterAdmin(
    master({ sessionId: "invalid" })), null);
});

test("07 no verifier rejected at construction", () => {
  assert.throws(() =>
    createRegistrationCloudAdminAuthenticator({}),
    /VERIFIED_SESSION_REQUIRED/);
});

test("08 trusted verifier identity accepted", async () => {
  const auth = createRegistrationCloudAdminAuthenticator({
    verifyAuthenticatedSession: async () => master()
  });
  assert.equal((await auth({})).canReviewRegistrations, true);
});

test("09 verification exception fails closed", async () => {
  const auth = createRegistrationCloudAdminAuthenticator({
    verifyAuthenticatedSession: async () => {
      throw new Error("SESSION_UNAVAILABLE");
    }
  });
  assert.equal(await auth({}), null);
});

test("10 client role fields do not grant access", async () => {
  const auth = createRegistrationCloudAdminAuthenticator({
    verifyAuthenticatedSession: async () => null
  });
  const req = { body: master(), headers: {
    role: "MASTER_ADMIN", reviewerId: "paisarule-master-admin"
  }};
  assert.equal(await auth(req), null);
});

test("11 forged session attributes rejected", async () => {
  const auth = createRegistrationCloudAdminAuthenticator({
    verifyAuthenticatedSession: async () =>
      master({ stepUpVerified: false })
  });
  assert.equal(await auth({}), null);
});

test("12 mapped principal immutable", () => {
  assert.equal(Object.isFrozen(
    mapVerifiedMasterAdmin(master())), true);
});
