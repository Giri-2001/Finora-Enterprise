"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createNativeSessionAuthority
} = require("./nativeSessionContract.cjs");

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
  sessionToken: "a".repeat(64)
};

const verified = {
  ...scope,
  status: "OWNER_SESSION_VALID"
};

test("Valid matching owner scope", () => {
  const auth = createNativeSessionAuthority();
  const result = auth.establish(login, verified);

  assert.equal(result.ownerId, scope.ownerId);
  assert.equal(result.businessId, scope.businessId);
  assert.equal(result.branchId, scope.branchId);
});

test("Session token is not exposed", () => {
  const auth = createNativeSessionAuthority();
  const result = auth.establish(login, verified);

  assert.equal("token" in result, false);
  assert.equal("sessionToken" in result, false);
  assert.match(result.binding, /^[a-f0-9]{64}$/);
});

test("Invalid token rejected", () => {
  const auth = createNativeSessionAuthority();

  assert.throws(() => auth.establish({
    ...login,
    sessionToken: "invalid"
  }, verified));
});

test("Non-owner role rejected", () => {
  const auth = createNativeSessionAuthority();

  assert.throws(() => auth.establish({
    ...login,
    role: "ADMIN"
  }, verified));
});

test("Different owner rejected", () => {
  const auth = createNativeSessionAuthority();

  assert.throws(() => auth.establish(login, {
    ...verified,
    ownerId: scope.branchId
  }));
});

test("Different business rejected", () => {
  const auth = createNativeSessionAuthority();

  assert.throws(() => auth.establish(login, {
    ...verified,
    businessId: scope.ownerId
  }));
});

test("Different branch rejected", () => {
  const auth = createNativeSessionAuthority();

  assert.throws(() => auth.establish(login, {
    ...verified,
    branchId: scope.ownerId
  }));
});

test("Expired server session rejected", () => {
  const auth = createNativeSessionAuthority();

  assert.throws(() => auth.establish(login, {
    ...verified,
    expiresAt: scope.databaseNow
  }));
});

test("Duplicate local establishment denied", () => {
  const auth = createNativeSessionAuthority();

  auth.establish(login, verified);

  assert.throws(() =>
    auth.establish(login, verified)
  );
});

test("Changed session scope fails closed", () => {
  const auth = createNativeSessionAuthority();

  auth.establish(login, verified);

  assert.throws(() =>
    auth.validateServerResponse({
      ...verified,
      branchId: scope.ownerId
    })
  );

  assert.equal(auth.currentScope(), null);
});

test("Matching server validation preserves scope", () => {
  const auth = createNativeSessionAuthority();

  const first = auth.establish(login, verified);
  const next = auth.validateServerResponse(verified);

  assert.equal(first.binding, next.binding);
});

test("Local session clearing", () => {
  const auth = createNativeSessionAuthority();

  auth.establish(login, verified);
  auth.clearLocalSession();

  assert.equal(auth.currentScope(), null);
});