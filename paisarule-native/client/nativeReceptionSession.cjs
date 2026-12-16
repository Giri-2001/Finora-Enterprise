"use strict";

// PAISARULE R50E-R42
// Privileged process session bridge.
// Local integration only.

const OPERATIONS = Object.freeze({
  validate: "verifySession",
  touch: "touchSession",
  logout: "logout"
});

function failure(status) {
  return Object.freeze({
    success: false,
    status
  });
}

function createNativeReceptionSession({
  ownerClient,
  authorizeSender
} = {}) {

  if (
    !ownerClient ||
    typeof authorizeSender !== "function" ||
    !Object.values(OPERATIONS).every(
      name => typeof ownerClient[name] === "function"
    )
  ) {
    throw Error("TRUSTED_DEPENDENCIES_REQUIRED");
  }

  let pending = false;

  async function handle(event, operation, ...args) {

    try {

      if (authorizeSender(event) !== true) {
        return failure("IPC_DENIED");
      }

      if (
        typeof operation !== "string" ||
        !Object.hasOwn(OPERATIONS, operation) ||
        args.length !== 0
      ) {
        return failure("INVALID_OPERATION");
      }

      if (pending) {
        return failure("REQUEST_IN_PROGRESS");
      }

    } catch {
      return failure("IPC_DENIED");
    }

    pending = true;

    try {

      const data = await ownerClient[
        OPERATIONS[operation]
      ]();

      if (!data || typeof data !== "object") {
        return failure("SESSION_UNAVAILABLE");
      }

      if (data.success !== true) {

        const allowed = new Set([
          "SESSION_REQUIRED",
          "SESSION_INVALID",
          "SESSION_EXPIRED",
          "SESSION_UNAVAILABLE",
          "SESSION_SCOPE_MISMATCH",
          "LOGOUT_UNCONFIRMED",
          "REQUEST_IN_PROGRESS",
          "NATIVE_CLIENT_DISABLED"
        ]);

        return failure(
          allowed.has(data.status)
            ? data.status
            : "SESSION_UNAVAILABLE"
        );
      }

      if (operation === "logout") {

        return data.status === "OWNER_LOGGED_OUT"
          ? Object.freeze({
              success: true,
              status: "OWNER_LOGGED_OUT"
            })
          : failure("LOGOUT_UNCONFIRMED");
      }

      const expectedStatus =
        operation === "touch"
          ? "OWNER_SESSION_RENEWED"
          : "OWNER_SESSION_VALID";

      if (
        data.status !== expectedStatus ||
        data.role !== "OWNER"
      ) {
        return failure("SESSION_UNAVAILABLE");
      }

      const uuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

      for (const key of [
        "ownerId",
        "businessId",
        "branchId"
      ]) {

        if (
          typeof data[key] !== "string" ||
          !uuid.test(data[key])
        ) {
          return failure("SESSION_UNAVAILABLE");
        }
      }

      if (
        typeof data.binding !== "string" ||
        !/^[a-f0-9]{64}$/.test(data.binding)
      ) {
        return failure("SESSION_UNAVAILABLE");
      }

      for (const key of [
        "databaseNow",
        "expiresAt",
        "loginAt"
      ]) {

        if (
          typeof data[key] !== "string" ||
          !Number.isFinite(Date.parse(data[key])) ||
          new Date(data[key]).toISOString() !== data[key]
        ) {
          return failure("SESSION_UNAVAILABLE");
        }
      }

      if (
        Date.parse(data.expiresAt) <=
          Date.parse(data.databaseNow) ||
        Date.parse(data.loginAt) >
          Date.parse(data.databaseNow)
      ) {
        return failure("SESSION_INVALID");
      }

      for (const key of [
        "username",
        "ownerName",
        "businessName",
        "branchName"
      ]) {

        if (
          typeof data[key] !== "string" ||
          data[key].length === 0 ||
          data[key].length > 256 ||
          /[\u0000-\u001f\u007f]/.test(data[key])
        ) {
          return failure("SESSION_UNAVAILABLE");
        }
      }

      // Explicit metadata allowlist.
      // No raw gateway response forwarding.

      return Object.freeze({
        success: true,
        status: expectedStatus,
        role: "OWNER",

        ownerId: data.ownerId,
        businessId: data.businessId,
        branchId: data.branchId,

        binding: data.binding,

        username: data.username,
        ownerName: data.ownerName,
        businessName: data.businessName,
        branchName: data.branchName,

        loginAt: data.loginAt,
        databaseNow: data.databaseNow,
        expiresAt: data.expiresAt
      });

    } catch {

      return failure("SESSION_UNAVAILABLE");

    } finally {
      pending = false;
    }
  }

  return Object.freeze({ handle });
}

module.exports = Object.freeze({
  createNativeReceptionSession
});