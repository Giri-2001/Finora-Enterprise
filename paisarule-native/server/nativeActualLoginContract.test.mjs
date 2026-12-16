import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

import {
  createNativeLoginDelivery
} from "./nativeLoginDelivery.mjs";

const require = createRequire(import.meta.url);

const {
  createNativePrivateSessionVault
} = require("../client/nativePrivateSessionVault.cjs");

const login = {
  success: true,
  status: "OWNER_LOGGED_IN",
  role: "OWNER",
  ownerId: "11111111-1111-4111-8111-111111111111",
  businessId: "22222222-2222-4222-8222-222222222222",
  branchId: "33333333-3333-4333-8333-333333333333",
  sessionId: "44444444-4444-4444-8444-444444444444",
  username: "testowner",
  sessionToken: "a".repeat(64),
  expiresAt: "2026-01-01T11:00:00.000Z"
};

// Actual response shape from R14.
// Synthetic data only. No real Owner credentials.

const verified = {
  success: true,
  status: "OWNER_SESSION_VALID",
  role: "OWNER",
  ownerId: login.ownerId,
  businessId: login.businessId,
  branchId: login.branchId,
  username: login.username,
  ownerName: "Test Owner",
  businessName: "Test Business",
  branchName: "Test Branch",
  loginAt: "2026-01-01T10:00:00.000Z",
  databaseNow: "2026-01-01T10:00:01.000Z",
  expiresAt: login.expiresAt
};

function fixture(options = {}) {
  return createNativeLoginDelivery({
    enabled: true,
    testOnly: true,
    verifySession: async () => verified,
    revokeIssuedSession: async () => true,
    ...options
  });
}

test("Actual Railway login has no databaseNow", async () => {

  assert.equal("databaseNow" in login, false);

  const result = await fixture().deliver(login);

  assert.equal(result.success, true);
  assert.equal(result.databaseNow, verified.databaseNow);
});

test("Database time comes from verified server session", async () => {

  const result = await fixture().deliver(login);

  assert.equal(
    result.databaseNow,
    verified.databaseNow
  );
});

test("Actual login contract reaches private vault", async () => {

  const result = await fixture().deliver(login);

  const vault = createNativePrivateSessionVault({
    monotonicNow: () => 1000
  });

  const scope = vault.establish(result, verified);

  assert.equal(vault.hasActiveSession(), true);
  assert.equal(scope.ownerId, login.ownerId);
  assert.equal(scope.businessId, login.businessId);
  assert.equal(scope.branchId, login.branchId);
  assert.equal("sessionToken" in scope, false);

  vault.clear();
});

test("Missing verification database time rejected", async () => {

  const data = { ...verified };
  delete data.databaseNow;

  const result = await fixture({
    verifySession: async () => data
  }).deliver(login);

  assert.equal(result.success, false);
  assert.equal("sessionToken" in result, false);
});

test("Malformed login timestamp rejected", async () => {

  const result = await fixture().deliver({
    ...login,
    databaseNow: "invalid"
  });

  assert.equal(result.success, false);
});

test("Invalid login expiry rejected", async () => {

  const result = await fixture().deliver({
    ...login,
    expiresAt: "invalid"
  });

  assert.equal(result.success, false);
});

test("Expired verified session triggers cleanup", async () => {

  let revoked = false;

  const result = await fixture({
    verifySession: async () => ({
      ...verified,
      expiresAt: verified.databaseNow
    }),

    revokeIssuedSession: async token => {
      assert.equal(token, login.sessionToken);
      revoked = true;
      return true;
    }
  }).deliver(login);

  assert.equal(result.success, false);
  assert.equal(revoked, true);
});

test("Different actual business scope rejected", async () => {

  const result = await fixture({
    verifySession: async () => ({
      ...verified,
      businessId: login.branchId
    })
  }).deliver(login);

  assert.equal(result.success, false);
  assert.equal("sessionToken" in result, false);
});