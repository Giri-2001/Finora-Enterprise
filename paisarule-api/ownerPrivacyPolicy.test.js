"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  requireAdminMetadataAccess,
  requireOwnerBranchAccess,
  requireAdminBusinessDataAccess,
  toAdminBranchSummary
} = require("./ownerPrivacyPolicy");

const admin = {
  role: "PAISARULE_ADMIN",
  active: true,
  serverVerified: true
};

const owner = {
  role: "OWNER",
  active: true,
  serverVerified: true,
  branchId: "BRANCH_A"
};

test("01 verified admin accesses metadata policy", () => {
  assert.equal(
    requireAdminMetadataAccess(admin),
    true
  );
});

test("02 unverified admin is denied", () => {
  assert.throws(
    () => requireAdminMetadataAccess({
      role: "PAISARULE_ADMIN",
      active: true
    }),
    { code: "ADMIN_METADATA_ACCESS_DENIED" }
  );
});

test("03 owner accesses own branch", () => {
  assert.deepEqual(
    requireOwnerBranchAccess(owner, "BRANCH_A"),
    { branchId: "BRANCH_A" }
  );
});

test("04 cross-branch access denied", () => {
  assert.throws(
    () => requireOwnerBranchAccess(owner, "BRANCH_B"),
    { code: "CROSS_BRANCH_ACCESS_DENIED" }
  );
});

test("05 client-supplied role alone is denied", () => {
  assert.throws(
    () => requireOwnerBranchAccess({
      role: "OWNER",
      active: true,
      branchId: "BRANCH_A"
    }, "BRANCH_A"),
    { code: "OWNER_SESSION_REQUIRED" }
  );
});

test("06 admin business data access denied", () => {
  assert.throws(
    () => requireAdminBusinessDataAccess(admin),
    { code: "ADMIN_BUSINESS_DATA_FORBIDDEN" }
  );
});

test("07 metadata projection excludes secrets", () => {
  const record = {
    ownerId: "OWNER_A",
    branchId: "BRANCH_A",
    username: "owner_a",
    accountStatus: "ACTIVE",
    subscriptionStatus: "ACTIVE",
    password: "SECRET",
    passwordHash: "HASH",
    customerRecords: [{ name: "Private" }],
    loans: [{ amount: 10000 }],
    collections: [{ amount: 500 }],
    reports: { private: true },
    email: "private@example.com"
  };

  const result = toAdminBranchSummary(admin, record);
  const keys = Object.keys(result).sort();

  assert.deepEqual(keys, [
    "accountStatus",
    "branchId",
    "ownerId",
    "subscriptionStatus",
    "username"
  ]);

  assert.equal(
    JSON.stringify(result).includes("SECRET"),
    false
  );

  assert.equal(
    JSON.stringify(result).includes("Private"),
    false
  );
});

test("08 owner cannot request admin metadata", () => {
  assert.throws(
    () => toAdminBranchSummary(owner, {
      ownerId: "O1",
      branchId: "B1",
      username: "user",
      accountStatus: "ACTIVE",
      subscriptionStatus: "ACTIVE"
    }),
    { code: "ADMIN_METADATA_ACCESS_DENIED" }
  );
});

test("09 invalid metadata fails closed", () => {
  assert.throws(
    () => toAdminBranchSummary(admin, {
      ownerId: "OWNER_A",
      branchId: "BRANCH_A",
      username: "",
      accountStatus: "ACTIVE",
      subscriptionStatus: "ACTIVE"
    }),
    { code: "INVALID_ADMIN_METADATA_USERNAME" }
  );
});