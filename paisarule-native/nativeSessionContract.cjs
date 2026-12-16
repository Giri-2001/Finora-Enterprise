"use strict";

// PAISARULE R50E-R1
// Native-only session response validation.
// No network calls, database writes or browser overrides.

const crypto = require("node:crypto");

const API_ORIGIN = "https://api.paisarule.com";

function validUuid(value) {
  return typeof value === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
}

function validToken(value) {
  return typeof value === "string" &&
    /^[a-f0-9]{64}$/.test(value);
}

function canonicalTime(value) {
  if (typeof value !== "string") return false;

  const date = new Date(value);

  return Number.isFinite(date.getTime()) &&
    date.toISOString() === value;
}

function normalizeServerScope(data, expectedStatus) {
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    data.success !== true ||
    data.status !== expectedStatus ||
    data.role !== "OWNER" ||
    !validUuid(data.ownerId) ||
    !validUuid(data.businessId) ||
    !validUuid(data.branchId) ||
    !canonicalTime(data.databaseNow) ||
    !canonicalTime(data.expiresAt) ||
    Date.parse(data.expiresAt) <= Date.parse(data.databaseNow)
  ) {
    return null;
  }

  return Object.freeze({
    ownerId: data.ownerId,
    businessId: data.businessId,
    branchId: data.branchId,
    expiresAt: data.expiresAt
  });
}

function sameScope(expected, actual) {
  return Boolean(
    expected &&
    actual &&
    expected.ownerId === actual.ownerId &&
    expected.businessId === actual.businessId &&
    expected.branchId === actual.branchId
  );
}

function createNativeSessionAuthority() {
  let active = null;

  function establish(login, verified) {
    if (active !== null) {
      throw Error("ACTIVE_SESSION_EXISTS");
    }

    const issued = normalizeServerScope(
      login,
      "OWNER_LOGGED_IN"
    );

    const confirmed = normalizeServerScope(
      verified,
      "OWNER_SESSION_VALID"
    );

    if (
      !issued ||
      !confirmed ||
      !validToken(login.sessionToken) ||
      !sameScope(issued, confirmed)
    ) {
      throw Error("NATIVE_SESSION_DENIED");
    }

    const binding = crypto
      .createHash("sha256")
      .update(
        "PAISARULE_NATIVE_BINDING_V1:" +
        login.sessionToken
      )
      .digest("hex");

    active = {
      token: login.sessionToken,
      scope: Object.freeze({
        ...confirmed,
        binding
      })
    };

    return active.scope;
  }

  function currentScope() {
    return active ? active.scope : null;
  }

  function validateServerResponse(data) {
    if (!active) {
      throw Error("SESSION_REQUIRED");
    }

    const confirmed = normalizeServerScope(
      data,
      "OWNER_SESSION_VALID"
    );

    if (
      !confirmed ||
      !sameScope(active.scope, confirmed)
    ) {
      active = null;
      throw Error("SESSION_SCOPE_CHANGED");
    }

    active.scope = Object.freeze({
      ...confirmed,
      binding: active.scope.binding
    });

    return active.scope;
  }

  function clearLocalSession() {
    active = null;
  }

  return Object.freeze({
    establish,
    currentScope,
    validateServerResponse,
    clearLocalSession
  });
}

module.exports = Object.freeze({
  API_ORIGIN,
  createNativeSessionAuthority
});