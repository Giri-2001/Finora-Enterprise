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

const token = "a".repeat(64);

const scope = {
  success: true,
  role: "OWNER",
  ownerId: "11111111-1111-4111-8111-111111111111",
  businessId: "22222222-2222-4222-8222-222222222222",
  branchId: "33333333-3333-4333-8333-333333333333",
  databaseNow: "2026-01-01T10:00:00.000Z",
  expiresAt: "2026-01-01T11:00:00.000Z"
};

const login = {
  ...scope,
  status: "OWNER_LOGGED_IN",
  sessionToken: token
};

const verified = {
  ...scope,
  status: "OWNER_SESSION_VALID"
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

test("Delivery disabled by default", async () => {
  const delivery = createNativeLoginDelivery();

  assert.equal(
    (await delivery.deliver(login)).status,
    "NATIVE_DELIVERY_DISABLED"
  );
});

test("Production activation rejected", () => {
  assert.throws(() =>
    createNativeLoginDelivery({
      enabled: true
    })
  );
});

test("Successful delivery requires verification", async () => {

  let checked = false;

  const delivery = fixture({
    verifySession: async value => {
      assert.equal(value, token);
      checked = true;
      return verified;
    }
  });

  const result = await delivery.deliver(login);

  assert.equal(checked, true);
  assert.equal(result.success, true);
  assert.equal(result.sessionToken, token);
});

test("Verified result preserves owner scope", async () => {

  const result =
    await fixture().deliver(login);

  assert.equal(result.ownerId, scope.ownerId);
  assert.equal(result.businessId, scope.businessId);
  assert.equal(result.branchId, scope.branchId);
});

test("Different owner cannot receive token", async () => {

  const delivery = fixture({
    verifySession: async () => ({
      ...verified,
      ownerId: scope.branchId
    })
  });

  const result = await delivery.deliver(login);

  assert.equal(result.success, false);
  assert.equal("sessionToken" in result, false);
});

test("Failed verification triggers cleanup", async () => {

  let revoked = false;

  const delivery = fixture({
    verifySession: async () => null,

    revokeIssuedSession: async value => {
      assert.equal(value, token);
      revoked = true;
      return true;
    }
  });

  const result = await delivery.deliver(login);

  assert.equal(revoked, true);
  assert.equal(result.success, false);
});

test("Unconfirmed cleanup prevents token delivery", async () => {

  const delivery = fixture({
    verifySession: async () => null,
    revokeIssuedSession: async () => false
  });

  const result = await delivery.deliver(login);

  assert.equal(
    result.status,
    "SESSION_CLEANUP_REQUIRED"
  );

  assert.equal("sessionToken" in result, false);
});

for (const status of [
  "ALREADY_LOGGED_IN",
  "INVALID_CREDENTIALS",
  "RATE_LIMITED"
]) {

  test("Preserve " + status, async () => {

    const result = await fixture().deliver({
      success: false,
      status
    });

    assert.equal(result.success, false);
    assert.equal(result.status, status);
  });
}

test("Unexpected server errors sanitized", async () => {

  const result = await fixture().deliver({
    success: false,
    status: "PRIVATE_SERVER_ERROR",
    sessionToken: token
  });

  assert.equal(
    result.status,
    "OWNER_AUTH_UNAVAILABLE"
  );

  assert.equal("sessionToken" in result, false);
});

test("Native private vault accepts verified delivery", async () => {

  const issued = await fixture().deliver(login);

  const vault = createNativePrivateSessionVault({
    monotonicNow: () => 1000
  });

  const result = vault.establish(
    issued,
    verified
  );

  assert.equal(vault.hasActiveSession(), true);
  assert.equal(result.ownerId, scope.ownerId);
  assert.equal(result.binding, issued.binding);

  assert.equal("sessionToken" in result, false);

  assert.equal(
    JSON.stringify(vault.snapshot())
      .includes(token),
    false
  );

  vault.clear();

  assert.equal(vault.snapshot(), null);
});