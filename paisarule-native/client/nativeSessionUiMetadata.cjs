"use strict";

// PAISARULE R50E-R35
// Privileged process only.
// Metadata is not a bearer credential.

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const BINDING = /^[a-f0-9]{64}$/;

function validDate(value) {

  if (typeof value !== "string") {
    return false;
  }

  const date = new Date(value);

  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString() === value
  );
}

function validName(value) {

  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 256 &&
    value === value.trim() &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

function createSessionUiMetadata(data, scope) {

  if (
    !data ||
    !scope ||
    data.success !== true ||
    data.status !== "OWNER_SESSION_VALID" ||
    data.role !== "OWNER"
  ) {
    throw Error("VERIFIED_SESSION_REQUIRED");
  }

  for (const key of [
    "ownerId",
    "businessId",
    "branchId"
  ]) {

    if (
      typeof scope[key] !== "string" ||
      !UUID.test(scope[key]) ||
      data[key] !== scope[key]
    ) {
      throw Error("SESSION_SCOPE_MISMATCH");
    }
  }

  if (
    typeof scope.binding !== "string" ||
    !BINDING.test(scope.binding)
  ) {
    throw Error("VERIFIED_BINDING_REQUIRED");
  }

  if (
    !validDate(data.databaseNow) ||
    !validDate(data.expiresAt) ||
    !validDate(scope.expiresAt) ||
    !validDate(data.loginAt) ||
    Date.parse(data.loginAt) >
      Date.parse(data.databaseNow) ||
    Date.parse(scope.expiresAt) <=
      Date.parse(data.databaseNow) ||
    Date.parse(data.expiresAt) <=
      Date.parse(data.databaseNow)
  ) {
    throw Error("INVALID_SESSION_TIME");
  }

  if (
    !validName(data.ownerName) ||
    !validName(data.businessName) ||
    !validName(data.branchName) ||
    typeof data.username !== "string" ||
    !/^[a-z0-9._]{3,64}$/.test(data.username)
  ) {
    throw Error("INVALID_DISPLAY_IDENTITY");
  }

  const expiresAt = new Date(
    Math.min(
      Date.parse(scope.expiresAt),
      Date.parse(data.expiresAt)
    )
  ).toISOString();

  // Explicit whitelist.
  // Never spread raw gateway responses.

  return Object.freeze({

    success: true,
    status: "OWNER_SESSION_VALID",
    role: "OWNER",

    ownerId: scope.ownerId,
    businessId: scope.businessId,
    branchId: scope.branchId,

    binding: scope.binding,

    username: data.username,
    ownerName: data.ownerName,
    businessName: data.businessName,
    branchName: data.branchName,

    loginAt: data.loginAt,
    databaseNow: data.databaseNow,
    expiresAt
  });
}

module.exports = Object.freeze({
  createSessionUiMetadata
});