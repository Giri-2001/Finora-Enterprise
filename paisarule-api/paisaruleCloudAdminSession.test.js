"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");

const {
  createCloudAdminSession,
  disconnectCloudAdminSession
} = require("./paisaruleCloudAdminSession");

const proof = "verified-test-proof-" + "x".repeat(30);
const pin = "1234567890";

function dependencies() {
  return {
    validateIdentityProof: async () => ({
      role: "MASTER_ADMIN",
      adminId: "test-master-admin"
    }),
    verifyPinRateLimited: async () => true,
    consumeIdentityProof: async () => true,
    createSession: async () => true,
    revokeSession: async () => true
  };
}

test("missing backend fails closed", async () => {
  const result = await createCloudAdminSession(
    { pin, identityProof: proof },
    {}
  );
  assert.equal(result.success, false);
});

test("PIN without identity proof is denied", async () => {
  const result = await createCloudAdminSession(
    { pin },
    dependencies()
  );
  assert.equal(result.success, false);
});

test("Owner identity cannot obtain Master Admin session", async () => {
  const deps = dependencies();
  deps.validateIdentityProof = async () => ({
    role: "OWNER",
    adminId: "owner"
  });

  const result = await createCloudAdminSession(
    { pin, identityProof: proof },
    deps
  );

  assert.equal(result.success, false);
});

test("incorrect PIN never creates session", async () => {
  const deps = dependencies();
  let writes = 0;

  deps.verifyPinRateLimited = async () => false;
  deps.createSession = async () => {
    writes++;
    return true;
  };

  const result = await createCloudAdminSession(
    { pin, identityProof: proof },
    deps
  );

  assert.equal(result.success, false);
  assert.equal(writes, 0);
});

test("reused identity proof cannot create session", async () => {
  const deps = dependencies();
  let writes = 0;

  deps.consumeIdentityProof = async () => false;
  deps.createSession = async () => {
    writes++;
    return true;
  };

  const result = await createCloudAdminSession(
    { pin, identityProof: proof },
    deps
  );

  assert.equal(result.success, false);
  assert.equal(writes, 0);
});

test("session stores token hash, not plaintext token", async () => {
  const deps = dependencies();
  let stored = null;

  deps.createSession = async record => {
    stored = record;
    return true;
  };

  const result = await createCloudAdminSession(
    { pin, identityProof: proof },
    deps
  );

  assert.equal(result.success, true);
  assert.equal(result.token.length, 64);
  assert.ok(stored);
  assert.equal(stored.role, "MASTER_ADMIN");
  assert.equal(stored.stepUpVerified, true);

  const expected = createHash("sha256")
    .update(result.token)
    .digest("hex");

  assert.equal(stored.tokenHash, expected);
  assert.equal(stored.token, undefined);
});

test("session persistence failure denies login", async () => {
  const deps = dependencies();
  deps.createSession = async () => false;

  const result = await createCloudAdminSession(
    { pin, identityProof: proof },
    deps
  );

  assert.equal(result.success, false);
  assert.equal(result.token, undefined);
});

test("disconnect revokes hashed session token", async () => {
  const deps = dependencies();

  const login = await createCloudAdminSession(
    { pin, identityProof: proof },
    deps
  );

  let revokedHash = "";

  deps.revokeSession = async input => {
    revokedHash = input.tokenHash;
    return true;
  };

  const result = await disconnectCloudAdminSession(
    login.token,
    deps
  );

  assert.equal(result.success, true);

  const expected = createHash("sha256")
    .update(login.token)
    .digest("hex");

  assert.equal(revokedHash, expected);
});

test("invalid session cannot disconnect", async () => {
  const result = await disconnectCloudAdminSession(
    "invalid-token",
    dependencies()
  );

  assert.equal(result.success, false);
});