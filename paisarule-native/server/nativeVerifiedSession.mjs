"use strict";

// PAISARULE R50E-R8
// SERVER ONLY - LOCAL SESSION VALIDATION HARNESS.
// Never include in EXE/APK.
// No live session creation or network requests.

function validUuid(value) {
  return typeof value === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
}

function validTime(value) {
  if (typeof value !== "string") return false;

  const date = new Date(value);

  return Number.isFinite(date.getTime()) &&
    date.toISOString() === value;
}

function validToken(value) {
  return typeof value === "string" &&
    /^[a-f0-9]{64}$/.test(value);
}

function validScope(data, status) {
  return Boolean(
    data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    data.success === true &&
    data.status === status &&
    data.role === "OWNER" &&
    validUuid(data.ownerId) &&
    validUuid(data.businessId) &&
    validUuid(data.branchId) &&
    validTime(data.databaseNow) &&
    validTime(data.expiresAt) &&
    Date.parse(data.expiresAt) >
      Date.parse(data.databaseNow)
  );
}

// PAISARULE R50E-R15
// Actual Railway login does not return databaseNow.
// Session verification remains the time authority.

function validLoginScope(data) {
  return Boolean(
    data &&
    data.success === true &&
    data.status === "OWNER_LOGGED_IN" &&
    data.role === "OWNER" &&
    validUuid(data.ownerId) &&
    validUuid(data.businessId) &&
    validUuid(data.branchId) &&
    validTime(data.expiresAt) &&
    (
      data.databaseNow === undefined ||
      (
        validTime(data.databaseNow) &&
        Date.parse(data.expiresAt) >
          Date.parse(data.databaseNow)
      )
    )
  );
}

function sameScope(a, b) {
  return (
    a.ownerId === b.ownerId &&
    a.businessId === b.businessId &&
    a.branchId === b.branchId
  );
}

function failure(status) {
  return Object.freeze({
    success: false,
    status
  });
}

export function createNativeVerifiedSession({
  enabled = false,
  testOnly = false,
  verifySession,
  revokeIssuedSession
} = {}) {

  if (enabled && testOnly !== true) {
    throw Error("LOCAL_TEST_MODE_REQUIRED");
  }

  if (
    enabled &&
    (
      typeof verifySession !== "function" ||
      typeof revokeIssuedSession !== "function"
    )
  ) {
    throw Error("SESSION_AUTHORITY_REQUIRED");
  }

  async function confirm(login) {
    if (!enabled) {
      return failure("NATIVE_SESSION_DISABLED");
    }

    if (
      !login ||
      login.success !== true ||
      login.status !== "OWNER_LOGGED_IN" ||
      !validToken(login.sessionToken)
    ) {
      return failure("INVALID_SESSION_ISSUANCE");
    }

    const token = login.sessionToken;

    async function rejectIssuedSession() {
      try {
        const revoked = await revokeIssuedSession(token);

        return failure(
          revoked === true
            ? "SESSION_VERIFICATION_FAILED"
            : "SESSION_CLEANUP_REQUIRED"
        );
      } catch {
        return failure("SESSION_CLEANUP_REQUIRED");
      }
    }

    try {
      if (!validLoginScope(login)) {
        return await rejectIssuedSession();
      }

      const verified = await verifySession(token);

      if (
        !validScope(verified, "OWNER_SESSION_VALID") ||
        !sameScope(login, verified) ||
        (
          login.databaseNow !== undefined &&
          Date.parse(verified.databaseNow) <
            Date.parse(login.databaseNow)
        )
      ) {
        return await rejectIssuedSession();
      }

      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(
          "PAISARULE_NATIVE_BINDING_V1:" + token
        )
      );

      const binding = Array.from(
        new Uint8Array(digest),
        byte => byte.toString(16).padStart(2, "0")
      ).join("");

      // Metadata only.
      // Actual secure token delivery is not enabled.
      // Never return this as a live login response.

      return Object.freeze({
        success: true,
        status: "NATIVE_SESSION_TEST_VERIFIED",
        role: "OWNER",
        ownerId: verified.ownerId,
        businessId: verified.businessId,
        branchId: verified.branchId,
        binding,
        databaseNow: verified.databaseNow,
        expiresAt: verified.expiresAt
      });

    } catch {
      return await rejectIssuedSession();
    }
  }

  return Object.freeze({ confirm });
}