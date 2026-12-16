"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createNativePrivateSessionVault
} = require("./nativePrivateSessionVault.cjs");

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

function fixture() {
  let now = 1000;

  const vault =
    createNativePrivateSessionVault({
      monotonicNow: () => now
    });

  return {
    vault,
    advance: ms => {
      now += ms;
    }
  };
}

test("Vault starts without a session", () => {
  const { vault } = fixture();

  assert.equal(vault.snapshot(), null);
  assert.equal(vault.hasActiveSession(), false);
});

test("Verified session can be established", () => {
  const { vault } = fixture();

  const result = vault.establish(
    login,
    verified
  );

  assert.equal(result.ownerId, scope.ownerId);
  assert.equal(vault.hasActiveSession(), true);
});

test("Token absent from public session snapshot", () => {
  const { vault } = fixture();

  vault.establish(login, verified);

  const result = vault.snapshot();

  assert.equal("token" in result, false);
  assert.equal("sessionToken" in result, false);

  assert.equal(
    JSON.stringify(result).includes(token),
    false
  );
});

test("No public token getter", () => {
  const { vault } = fixture();

  assert.equal("getToken" in vault, false);
  assert.equal("token" in vault, false);
  assert.equal("authorization" in vault, false);
});

test("Invalid session token rejected", () => {
  const { vault } = fixture();

  assert.throws(() =>
    vault.establish({
      ...login,
      sessionToken: "invalid"
    }, verified)
  );

  assert.equal(vault.hasActiveSession(), false);
});

test("Duplicate local login denied", () => {
  const { vault } = fixture();

  vault.establish(login, verified);

  assert.throws(() =>
    vault.establish(login, verified)
  );

  assert.equal(vault.hasActiveSession(), true);
});

test("Server-derived session deadline", () => {
  const { vault } = fixture();

  vault.establish(login, verified);

  assert.equal(
    vault.remainingMs(),
    3600000
  );
});

test("Expired session automatically cleared", () => {
  const { vault, advance } = fixture();

  vault.establish(login, verified);
  advance(3600000);

  assert.equal(vault.snapshot(), null);
  assert.equal(vault.hasActiveSession(), false);
});

test("Different owner invalidates session", () => {
  const { vault } = fixture();

  vault.establish(login, verified);

  assert.throws(() =>
    vault.validateServerResponse({
      ...verified,
      ownerId: scope.branchId
    })
  );

  assert.equal(vault.snapshot(), null);
});

test("Different business invalidates session", () => {
  const { vault } = fixture();

  vault.establish(login, verified);

  assert.throws(() =>
    vault.validateServerResponse({
      ...verified,
      businessId: scope.ownerId
    })
  );

  assert.equal(vault.snapshot(), null);
});

test("Different branch invalidates session", () => {
  const { vault } = fixture();

  vault.establish(login, verified);

  assert.throws(() =>
    vault.validateServerResponse({
      ...verified,
      branchId: scope.ownerId
    })
  );

  assert.equal(vault.snapshot(), null);
});

test("Matching validation retains session", () => {
  const { vault } = fixture();

  vault.establish(login, verified);

  vault.validateServerResponse(verified);

  assert.equal(vault.hasActiveSession(), true);
});

test("Validation cannot silently extend deadline", () => {
  const { vault, advance } = fixture();

  vault.establish(login, verified);
  advance(60000);

  vault.validateServerResponse(verified);

  assert.equal(
    vault.remainingMs(),
    3540000
  );
});

test("Shorter server deadline respected", () => {
  const { vault } = fixture();

  vault.establish(login, verified);

  vault.validateServerResponse({
    ...verified,
    expiresAt: "2026-01-01T10:30:00.000Z"
  });

  assert.equal(
    vault.remainingMs(),
    1800000
  );
});

test("Local clearing removes active session", () => {
  const { vault } = fixture();

  vault.establish(login, verified);
  vault.clear();

  assert.equal(vault.snapshot(), null);
  assert.equal(vault.remainingMs(), 0);
});

test("Validation without session rejected", () => {
  const { vault } = fixture();

  assert.throws(() =>
    vault.validateServerResponse(verified)
  );
});

test("Invalid monotonic clock rejected", () => {
  const vault =
    createNativePrivateSessionVault({
      monotonicNow: () => NaN
    });

  assert.throws(() =>
    vault.establish(login, verified)
  );

  assert.equal(vault.snapshot(), null);
});