"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
  createOwnerSessionAuthority
} = require("./ownerServerSessionAuthority");

const TOKEN = "a".repeat(64);
const HEADER = "Bearer " + TOKEN;
const DIGEST = crypto
  .createHash("sha256")
  .update(TOKEN)
  .digest("hex");

const TIME = Date.parse("2026-11-17T12:00:00Z");

function record(overrides = {}) {
  return {
    active: true,
    revokedAt: null,
    role: "OWNER",
    ownerId: "OWNER_A",
    branchId: "BRANCH_A",
    expiresAt: "2026-11-17T13:00:00Z",
    ...overrides
  };
}

function authority(value = record()) {
  return createOwnerSessionAuthority({
    lookupByTokenDigest: async digest =>
      digest === DIGEST ? value : null,
    now: () => TIME
  });
}

test("01 missing token denied", async () => {
  await assert.rejects(
    authority().authorizeOwner(null, "BRANCH_A"),
    { code: "SESSION_NOT_AUTHORIZED" }
  );
});

test("02 malformed token denied", async () => {
  await assert.rejects(
    authority().authorizeOwner(
      "Bearer invalid",
      "BRANCH_A"
    ),
    { code: "SESSION_NOT_AUTHORIZED" }
  );
});

test("03 unknown token denied", async () => {
  await assert.rejects(
    authority().authorizeOwner(
      "Bearer " + "b".repeat(64),
      "BRANCH_A"
    ),
    { code: "SESSION_NOT_AUTHORIZED" }
  );
});

test("04 expired session denied", async () => {
  await assert.rejects(
    authority(record({
      expiresAt: "2026-11-17T11:00:00Z"
    })).authorizeOwner(HEADER, "BRANCH_A"),
    { code: "SESSION_NOT_AUTHORIZED" }
  );
});

test("05 revoked session denied", async () => {
  await assert.rejects(
    authority(record({
      revokedAt: "2026-11-17T11:00:00Z"
    })).authorizeOwner(HEADER, "BRANCH_A"),
    { code: "SESSION_NOT_AUTHORIZED" }
  );
});

test("06 owner own branch allowed", async () => {
  assert.deepEqual(
    await authority().authorizeOwner(
      HEADER,
      "BRANCH_A"
    ),
    { branchId: "BRANCH_A" }
  );
});

test("07 other branch denied", async () => {
  await assert.rejects(
    authority().authorizeOwner(
      HEADER,
      "BRANCH_B"
    ),
    { code: "CROSS_BRANCH_ACCESS_DENIED" }
  );
});

test("08 client role claim cannot authorize", async () => {
  await assert.rejects(
    authority().authorizeOwner(
      {
        role: "PAISARULE_ADMIN",
        active: true,
        serverVerified: true
      },
      "BRANCH_A"
    ),
    { code: "SESSION_NOT_AUTHORIZED" }
  );
});

test("09 owner cannot access admin", async () => {
  await assert.rejects(
    authority().authorizeAdmin(HEADER),
    { code: "ADMIN_METADATA_ACCESS_DENIED" }
  );
});

test("10 admin metadata excludes business data", async () => {
  const adminAuthority = authority(
    record({ role: "PAISARULE_ADMIN" })
  );

  const result = await adminAuthority.adminBranchSummary(
    HEADER,
    {
      ownerId: "OWNER_A",
      branchId: "BRANCH_A",
      username: "user_a",
      accountStatus: "ACTIVE",
      subscriptionStatus: "ACTIVE",
      passwordHash: "private_hash",
      customers: [{ name: "Private" }],
      loans: [{ amount: 10000 }]
    }
  );

  assert.equal(result.username, "user_a");
  assert.equal("passwordHash" in result, false);
  assert.equal("customers" in result, false);
  assert.equal("loans" in result, false);
});

test("11 admin cannot read business data", async () => {
  await assert.rejects(
    authority(
      record({ role: "PAISARULE_ADMIN" })
    ).denyAdminBusinessData(HEADER),
    { code: "ADMIN_BUSINESS_DATA_FORBIDDEN" }
  );
});

test("12 lookup error fails closed", async () => {
  const auth = createOwnerSessionAuthority({
    lookupByTokenDigest: async () => {
      throw new Error("PRIVATE_DB_ERROR");
    },
    now: () => TIME
  });

  await assert.rejects(
    auth.authorizeOwner(HEADER, "BRANCH_A"),
    { code: "SESSION_NOT_AUTHORIZED" }
  );
});

test("13 inactive session denied", async () => {
  await assert.rejects(
    authority(
      record({ active: false })
    ).authorizeOwner(HEADER, "BRANCH_A"),
    { code: "SESSION_NOT_AUTHORIZED" }
  );
});

test("14 admin cannot claim owner branch", async () => {
  await assert.rejects(
    authority(
      record({ role: "PAISARULE_ADMIN" })
    ).authorizeOwner(HEADER, "BRANCH_A"),
    { code: "ACCESS_DENIED" }
  );
});