"use strict";

// PAISARULE R50E-R16
// SERVER ONLY. Never package into EXE or APK.
// Reuses existing server-side session gateway.
// No production activation in this stage.

import {
  createOwnerSessionGateway
} from "../../paisarule-registration-worker/ownerSessionGateway.D521.mjs";

const INTERNAL_ORIGIN = "https://paisarule.com";

const ROUTES = Object.freeze({
  verify: "/owner/auth/session",
  touch: "/owner/auth/session/touch",
  logout: "/owner/auth/session/logout"
});

function validToken(token) {
  return typeof token === "string" &&
    /^[a-f0-9]{64}$/.test(token);
}

function failure(status) {
  return Object.freeze({
    success: false,
    status
  });
}

export function createNativeSessionLifecycle({
  enabled = false,
  testOnly = false,
  upstreamFetch
} = {}) {

  if (enabled && testOnly !== true) {
    throw Error("LOCAL_TEST_MODE_REQUIRED");
  }

  if (enabled && typeof upstreamFetch !== "function") {
    throw Error("UPSTREAM_DEPENDENCY_REQUIRED");
  }

  const gateway = enabled
    ? createOwnerSessionGateway({ upstreamFetch })
    : null;

  async function execute(operation, token) {

    if (!enabled) {
      return failure("NATIVE_SESSION_DISABLED");
    }

    if (!validToken(token)) {
      return failure("SESSION_REQUIRED");
    }

    if (!Object.hasOwn(ROUTES, operation)) {
      return failure("INVALID_SESSION_OPERATION");
    }

    try {

      // Internal server request to the existing
      // gateway function, not a client HTTP request.
      // No browser cookie or client identity forwarding.

      const request = new Request(
        INTERNAL_ORIGIN + ROUTES[operation],
        {
          method: operation === "verify"
            ? "GET"
            : "POST",

          headers: {
            Accept: "application/json",
            Authorization: "Bearer " + token,
            Origin: INTERNAL_ORIGIN
          }
        }
      );

      const response = await gateway(request);
      const data = await response.json();

      if (
        response.status !== 200 ||
        data?.success !== true
      ) {

        const allowed = new Set([
          "SESSION_REQUIRED",
          "SESSION_INVALID",
          "SESSION_VALIDATION_UNAVAILABLE",
          "SESSION_SERVICE_UNAVAILABLE",
          "RATE_LIMITED"
        ]);

        return failure(
          allowed.has(data?.status)
            ? data.status
            : "SESSION_SERVICE_UNAVAILABLE"
        );
      }

      return Object.freeze(data);

    } catch {
      return failure("SESSION_SERVICE_UNAVAILABLE");
    }
  }

  async function verifySession(token) {
    return execute("verify", token);
  }

  async function renewSession(token) {

    const renewed = await execute("touch", token);

    if (
      !renewed.success ||
      renewed.status !== "OWNER_SESSION_RENEWED"
    ) {
      return failure(
        renewed.success
          ? "SESSION_SERVICE_UNAVAILABLE"
          : renewed.status
      );
    }

    // Touch does not return businessId.
    // Obtain the complete server-authoritative scope.

    const verified = await verifySession(token);

    if (
      !verified.success ||
      verified.status !== "OWNER_SESSION_VALID" ||
      renewed.ownerId !== verified.ownerId ||
      renewed.branchId !== verified.branchId ||
      Date.parse(verified.databaseNow) <
        Date.parse(renewed.databaseNow) ||
      Date.parse(verified.expiresAt) <
        Date.parse(renewed.expiresAt)
    ) {
      return failure("SESSION_REVALIDATION_FAILED");
    }

    return verified;
  }

  async function revokeIssuedSession(token) {

    const result = await execute("logout", token);

    return (
      result.success === true &&
      result.status === "OWNER_LOGGED_OUT"
    );
  }

  return Object.freeze({
    verifySession,
    renewSession,
    revokeIssuedSession
  });
}