"use strict";

// PAISARULE_C_ADMIN_R13
// Device-independent Master Admin Login composition.
// Does not issue OTPs or enroll PINs.
// Does not expose any HTTP endpoint.
// Must not be activated until verified MFA issuance,
// database migrations, and deployment review are complete.

const {
  createCloudAdminSession,
  disconnectCloudAdminSession
} = require("./paisaruleCloudAdminSession");

const {
  createAtomicCloudAdminLogin
} = require("./paisaruleCloudAdminAtomicLogin");
const {
  createCloudAdminRepository
} = require("./paisaruleCloudAdminRepository");

const {
  createCloudAdminPinRepository
} = require("./paisaruleCloudAdminPinRepository");

const {
  createCloudAdminMfaRepository
} = require("./paisaruleCloudAdminMfaRepository");

function createCloudAdminLoginService(pool, overrides = {}) {
  if (
    !pool ||
    typeof pool.query !== "function" ||
    typeof pool.connect !== "function"
  ) {
    throw new Error("CLOUD_POSTGRES_POOL_REQUIRED");
  }

  const sessions =
    overrides.sessions || createCloudAdminRepository(pool);

  const pins =
    overrides.pins || createCloudAdminPinRepository(pool);

  const mfa =
    overrides.mfa || createCloudAdminMfaRepository(pool);

  if (
    typeof sessions.createSession !== "function" ||
    typeof sessions.verifySession !== "function" ||
    typeof sessions.revokeSession !== "function" ||
    typeof pins.verifyPinRateLimited !== "function" ||
    typeof mfa.validateIdentityProof !== "function" ||
    typeof mfa.consumeIdentityProof !== "function"
  ) {
    throw new Error("INVALID_CLOUD_ADMIN_AUTH_ADAPTER");
  }

  const dependencies = {
    validateIdentityProof: proof =>
      mfa.validateIdentityProof(proof),

    verifyPinRateLimited: input =>
      pins.verifyPinRateLimited(input),

    consumeIdentityProof: input =>
      mfa.consumeIdentityProof(input),

    createSession: record =>
      sessions.createSession(record),

    revokeSession: input =>
      sessions.revokeSession(input)
  };

  // PAISARULE_C_ADMIN_R15
  // MFA proof consumption and session INSERT are atomic.
  const atomicLogin = createAtomicCloudAdminLogin(
    pool,
    {
      validateIdentityProof: dependencies.validateIdentityProof,
      verifyPinRateLimited: dependencies.verifyPinRateLimited
    }
  );

  async function login(input) {
    return atomicLogin.login(input);
  }

  async function disconnect(token) {
    return disconnectCloudAdminSession(
      token,
      dependencies
    );
  }

  async function verifySession(token) {
    return sessions.verifySession(token);
  }

  return {
    login,
    disconnect,
    verifySession
  };
}

module.exports = {
  createCloudAdminLoginService
};