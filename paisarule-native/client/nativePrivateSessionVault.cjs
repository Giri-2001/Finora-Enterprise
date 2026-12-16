"use strict";

// PAISARULE R50E-R9
// Native main-process only.
// Memory-only session vault.
// Never expose the vault itself through IPC.
// No disk persistence or production network calls.

const {
  createNativeSessionAuthority
} = require("../nativeSessionContract.cjs");

const {
  performance
} = require("node:perf_hooks");

function createNativePrivateSessionVault({
  monotonicNow = () => performance.now()
} = {}) {

  if (typeof monotonicNow !== "function") {
    throw Error("INVALID_CLOCK");
  }

  const authority = createNativeSessionAuthority();

  let privateToken = null;
  let deadline = null;

  function clear() {
    privateToken = null;
    deadline = null;
    authority.clearLocalSession();
  }

  function remainingMs() {
    if (deadline === null) return 0;

    const current = monotonicNow();

    if (!Number.isFinite(current)) {
      clear();
      return 0;
    }

    return Math.max(0, deadline - current);
  }

  function snapshot() {
    if (
      privateToken === null ||
      remainingMs() <= 0
    ) {
      clear();
      return null;
    }

    return authority.currentScope();
  }

  function establish(login, verified) {

    if (snapshot() !== null) {
      throw Error("ACTIVE_SESSION_EXISTS");
    }

    try {
      const scope =
        authority.establish(login, verified);

      const duration =
        Date.parse(verified.expiresAt) -
        Date.parse(verified.databaseNow);

      const current = monotonicNow();

      if (
        !Number.isFinite(duration) ||
        duration <= 0 ||
        !Number.isFinite(current)
      ) {
        throw Error("INVALID_SESSION_EXPIRY");
      }

      privateToken = login.sessionToken;
      deadline = current + duration;

      return scope;

    } catch (error) {
      clear();
      throw error;
    }
  }

  function validateServerResponse(verified) {

    if (!snapshot()) {
      throw Error("SESSION_REQUIRED");
    }

    try {
      const scope =
        authority.validateServerResponse(verified);

      const duration =
        Date.parse(verified.expiresAt) -
        Date.parse(verified.databaseNow);

      const current = monotonicNow();

      if (
        !Number.isFinite(duration) ||
        duration <= 0 ||
        !Number.isFinite(current)
      ) {
        throw Error("INVALID_SESSION_EXPIRY");
      }

      // Revalidation may shorten the local deadline.
      // It must not silently renew the server session.
      deadline = Math.min(
        deadline,
        current + duration
      );

      if (remainingMs() <= 0) {
        throw Error("SESSION_EXPIRED");
      }

      return scope;

    } catch (error) {
      clear();
      throw error;
    }
  }


  // Renewal is allowed only after an explicit,
  // verified server touch response.

  function renewFromServer(renewed) {

    const original = snapshot();

    if (!original) {
      throw Error("SESSION_REQUIRED");
    }

    if (
      renewed?.success !== true ||
      renewed.status !== "OWNER_SESSION_RENEWED" ||
      renewed.role !== "OWNER" ||
      renewed.ownerId !== original.ownerId ||
      renewed.businessId !== original.businessId ||
      renewed.branchId !== original.branchId
    ) {
      throw Error("INVALID_RENEWAL_SCOPE");
    }

    const duration =
      Date.parse(renewed.expiresAt) -
      Date.parse(renewed.databaseNow);

    const current = monotonicNow();

    if (
      !Number.isFinite(duration) ||
      duration <= 0 ||
      duration > 3600000 ||
      !Number.isFinite(current) ||
      Date.parse(renewed.expiresAt) <
        Date.parse(original.expiresAt)
    ) {
      throw Error("INVALID_RENEWAL_EXPIRY");
    }

    try {

      const verified = {
        ...renewed,
        status: "OWNER_SESSION_VALID"
      };

      const scope =
        authority.validateServerResponse(verified);

      if (
        !scope ||
        scope.binding !== original.binding ||
        scope.expiresAt !== renewed.expiresAt
      ) {
        throw Error("RENEWAL_NOT_CONFIRMED");
      }

      deadline = current + duration;

      return scope;

    } catch (error) {

      clear();
      throw error;
    }
  }

  function hasActiveSession() {
    return snapshot() !== null;
  }

  // No generic token getter.
  // No arbitrary authenticated request method.
  // Future trusted transport integration must use
  // fixed, explicitly authorized business operations.

  return Object.freeze({
    establish,
    snapshot,
    hasActiveSession,
    remainingMs,
    validateServerResponse,
    renewFromServer,
    clear
  });
}

module.exports = Object.freeze({
  createNativePrivateSessionVault
});