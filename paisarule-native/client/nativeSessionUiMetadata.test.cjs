"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createSessionUiMetadata
} = require("./nativeSessionUiMetadata.cjs");

const scope = {

  ownerId: "11111111-1111-4111-8111-111111111111",
  businessId: "22222222-2222-4222-8222-222222222222",
  branchId: "33333333-3333-4333-8333-333333333333",

  binding: "a".repeat(64),

  expiresAt: "2026-01-01T11:00:00.000Z"
};

const data = {

  success: true,
  status: "OWNER_SESSION_VALID",
  role: "OWNER",

  ownerId: scope.ownerId,
  businessId: scope.businessId,
  branchId: scope.branchId,

  username: "testowner",
  ownerName: "Test Owner",
  businessName: "Test Business",
  branchName: "Test Branch",

  loginAt: "2026-01-01T10:00:00.000Z",
  databaseNow: "2026-01-01T10:00:01.000Z",
  expiresAt: scope.expiresAt
};

test("Verified UI metadata contract", () => {

  const result =
    createSessionUiMetadata(data, scope);

  assert.equal(result.success, true);
  assert.equal(result.binding, scope.binding);
  assert.equal(result.ownerId, scope.ownerId);
  assert.equal(result.businessId, scope.businessId);
  assert.equal(result.branchId, scope.branchId);
  assert.equal(result.loginAt, data.loginAt);
  assert.equal(result.databaseNow, data.databaseNow);
});

test("Missing vault binding rejected", () => {

  assert.throws(() =>
    createSessionUiMetadata(data, {
      ...scope,
      binding: undefined
    })
  );
});

test("Malformed binding rejected", () => {

  assert.throws(() =>
    createSessionUiMetadata(data, {
      ...scope,
      binding: "invalid"
    })
  );
});

test("Wrong owner scope rejected", () => {

  assert.throws(() =>
    createSessionUiMetadata({
      ...data,
      ownerId: scope.branchId
    }, scope)
  );
});

test("Wrong business scope rejected", () => {

  assert.throws(() =>
    createSessionUiMetadata({
      ...data,
      businessId: scope.ownerId
    }, scope)
  );
});

test("Wrong branch scope rejected", () => {

  assert.throws(() =>
    createSessionUiMetadata({
      ...data,
      branchId: scope.businessId
    }, scope)
  );
});

test("Unverified session rejected", () => {

  assert.throws(() =>
    createSessionUiMetadata({
      ...data,
      success: false
    }, scope)
  );
});

test("Expired session rejected", () => {

  assert.throws(() =>
    createSessionUiMetadata({
      ...data,
      databaseNow: scope.expiresAt
    }, scope)
  );
});

test("Future login time rejected", () => {

  assert.throws(() =>
    createSessionUiMetadata({
      ...data,
      loginAt: scope.expiresAt
    }, scope)
  );
});

test("Metadata cannot silently extend expiry", () => {

  const result =
    createSessionUiMetadata({
      ...data,
      expiresAt: "2026-01-01T12:00:00.000Z"
    }, scope);

  assert.equal(
    result.expiresAt,
    scope.expiresAt
  );
});

test("Raw session token excluded", () => {

  const token = "b".repeat(64);

  const result =
    createSessionUiMetadata({
      ...data,
      sessionToken: token,
      authorization: "Bearer " + token
    }, scope);

  assert.equal("sessionToken" in result, false);
  assert.equal("authorization" in result, false);

  assert.equal(
    JSON.stringify(result).includes(token),
    false
  );
});

test("Caller supplied binding not trusted", () => {

  const result =
    createSessionUiMetadata({
      ...data,
      binding: "c".repeat(64)
    }, scope);

  assert.equal(
    result.binding,
    scope.binding
  );
});

test("Invalid display name rejected", () => {

  assert.throws(() =>
    createSessionUiMetadata({
      ...data,
      ownerName: ""
    }, scope)
  );
});

test("Metadata is immutable", () => {

  const result =
    createSessionUiMetadata(data, scope);

  assert.equal(
    Object.isFrozen(result),
    true
  );
});