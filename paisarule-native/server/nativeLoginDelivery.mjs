"use strict";

// PAISARULE R50E-R12
// SERVER ONLY - LOCAL INTEGRATION.
// Never expose to the renderer.
// Production activation remains disabled.

import {
  createNativeVerifiedSession
} from "./nativeVerifiedSession.mjs";

function failure(status) {
  return Object.freeze({
    success: false,
    status
  });
}

export function createNativeLoginDelivery({
  enabled = false,
  testOnly = false,
  verifySession,
  revokeIssuedSession
} = {}) {

  if (enabled && testOnly !== true) {
    throw Error("LOCAL_TEST_MODE_REQUIRED");
  }

  const verifier = createNativeVerifiedSession({
    enabled,
    testOnly,
    verifySession,
    revokeIssuedSession
  });

  async function deliver(login) {

    if (!enabled) {
      return failure("NATIVE_DELIVERY_DISABLED");
    }

    if (login?.success === false) {

      const allowed = [
        "ALREADY_LOGGED_IN",
        "INVALID_CREDENTIALS",
        "RATE_LIMITED"
      ];

      return failure(
        allowed.includes(login.status)
          ? login.status
          : "OWNER_AUTH_UNAVAILABLE"
      );
    }

    const verified = await verifier.confirm(login);

    if (!verified.success) {
      return failure(verified.status);
    }

    // This result is for a trusted native process
    // in local tests only. Never send it to a
    // browser renderer or write it to logs.

    return Object.freeze({
      success: true,
      status: "OWNER_LOGGED_IN",
      role: "OWNER",

      ownerId: verified.ownerId,
      businessId: verified.businessId,
      branchId: verified.branchId,

      binding: verified.binding,
      databaseNow: verified.databaseNow,
      expiresAt: verified.expiresAt,

      sessionToken: login.sessionToken
    });
  }

  return Object.freeze({ deliver });
}