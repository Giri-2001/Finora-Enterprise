"use strict";

// PAISARULE_C_ADMIN_R4
// Device-independent, server-authoritative Admin sessions.
// No Electron, DPAPI, local database or device-bound secrets.

const {
  randomBytes,
  randomUUID,
  createHash
} = require("node:crypto");

const SESSION_MS = 30 * 60 * 1000;
const PIN = /^[0-9]{10}$/;
const TOKEN = /^[a-f0-9]{64}$/;

function hashToken(token) {
  return createHash("sha256")
    .update(token, "utf8")
    .digest("hex");
}

function failure(code) {
  return {
    success: false,
    error: code
  };
}

function validLoginDeps(deps) {
  return Boolean(
    deps &&
    typeof deps.validateIdentityProof === "function" &&
    typeof deps.verifyPinRateLimited === "function" &&
    typeof deps.consumeIdentityProof === "function" &&
    typeof deps.createSession === "function"
  );
}

// The identity proof must originate from a separate,
// server-verified MFA/OTP workflow.
//
// verifyPinRateLimited MUST enforce persistent atomic
// attempt limits in its database adapter.
//
// createSession MUST persist only tokenHash, never token.
async function createCloudAdminSession(input, deps) {
  if (!validLoginDeps(deps)) {
    return failure("CLOUD_AUTH_NOT_CONFIGURED");
  }

  if (
    !input ||
    typeof input !== "object" ||
    typeof input.pin !== "string" ||
    !PIN.test(input.pin) ||
    typeof input.identityProof !== "string" ||
    input.identityProof.length < 20 ||
    input.identityProof.length > 4096
  ) {
    return failure("INVALID_ADMIN_AUTH_REQUEST");
  }

  try {
    const identity = await deps.validateIdentityProof(
      input.identityProof
    );

    if (
      !identity ||
      identity.role !== "MASTER_ADMIN" ||
      typeof identity.adminId !== "string" ||
      !identity.adminId.trim()
    ) {
      return failure("ADMIN_IDENTITY_NOT_VERIFIED");
    }

    const pinValid = await deps.verifyPinRateLimited({
      adminId: identity.adminId,
      pin: input.pin
    });

    if (pinValid !== true) {
      return failure("ADMIN_AUTH_DENIED");
    }

    // Atomic one-time MFA proof consumption.
    const consumed = await deps.consumeIdentityProof({
      proof: input.identityProof,
      adminId: identity.adminId
    });

    if (consumed !== true) {
      return failure("ADMIN_IDENTITY_PROOF_EXPIRED");
    }

    const token = randomBytes(32).toString("hex");
    const tokenHash = hashToken(token);
    const sessionId = randomUUID();
    const expiresAt = new Date(
      Date.now() + SESSION_MS
    ).toISOString();

    const saved = await deps.createSession({
      adminId: identity.adminId,
      sessionId,
      tokenHash,
      expiresAt,
      role: "MASTER_ADMIN",
      stepUpVerified: true
    });

    if (saved !== true) {
      return failure("ADMIN_SESSION_NOT_PERSISTED");
    }

    return {
      success: true,
      token,
      sessionId,
      expiresAt
    };
  } catch {
    return failure("CLOUD_ADMIN_AUTH_UNAVAILABLE");
  }
}

async function disconnectCloudAdminSession(token, deps) {
  if (
    !deps ||
    typeof deps.revokeSession !== "function"
  ) {
    return failure("CLOUD_AUTH_NOT_CONFIGURED");
  }

  if (typeof token !== "string" || !TOKEN.test(token)) {
    return failure("ADMIN_SESSION_INVALID");
  }

  try {
    const revoked = await deps.revokeSession({
      tokenHash: hashToken(token)
    });

    if (revoked !== true) {
      return failure("ADMIN_SESSION_REVOKE_UNCONFIRMED");
    }

    return { success: true };
  } catch {
    return failure("ADMIN_SESSION_REVOKE_UNCONFIRMED");
  }
}

module.exports = {
  createCloudAdminSession,
  disconnectCloudAdminSession
};