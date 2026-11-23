"use strict";

/*
 * PAISARULE D122
 * Cloud Master Admin Runtime Composition
 *
 * Not registered in server.js.
 * Disabled by default.
 *
 * Reuses:
 * - Existing PostgreSQL-backed PIN repository
 * - Existing PostgreSQL-backed Login Service
 * - Existing Gmail OTP Login Flow
 * - D118 Five-Route Cloud Authentication Gateway
 *
 * The caller must supply verified server configuration.
 * No environment variables or secrets are loaded here.
 */

const {
  createCloudAdminPinRepository
} = require("./paisaruleCloudAdminPinRepository");

const {
  createCloudAdminLoginService
} = require("./paisaruleCloudAdminLoginService");

const {
  createCloudAdminCloudLoginFlow
} = require("./paisaruleCloudAdminCloudLoginFlow");

const {
  createCloudAdminAuthenticationGateway
} = require("./paisaruleCloudAdminAuthenticationGateway");

const {
  createCloudAdminRateLimit
} = require("./paisaruleCloudAdminRateLimit");

const {
  createCloudAdminCloudAuthority
} = require("./paisaruleCloudAdminCloudAuthority");

const {
  createCloudAdminCloudMailTransport
} = require("./paisaruleCloudAdminCloudMailTransport");

function createCloudAdminCloudRuntime(options = {}) {
  if (options.enabled !== true) {
    return Object.freeze({
      enabled: false,
      handle: createCloudAdminAuthenticationGateway({
        enabled: false
      })
    });
  }

  const {
    pool,
    otpSecret,
    resendApiKey,
    csrfSecret,
    teamName,
    audience,
    allowedEmail,
    fetchImpl
  } = options;

  if (
    !pool ||
    typeof pool.query !== "function" ||
    typeof pool.connect !== "function" ||
    !Buffer.isBuffer(otpSecret) ||
    otpSecret.length !== 32 ||
    typeof allowedEmail !== "string" ||
    typeof resendApiKey !== "string" ||
    typeof pool.query !== "function" ||
    !Buffer.isBuffer(csrfSecret) ||
    csrfSecret.length < 32 ||
    typeof teamName !== "string" ||
    !/^[a-z0-9-]{3,63}$/.test(teamName) ||
    typeof audience !== "string" ||
    !/^[a-f0-9]{64}$/i.test(audience) ||
    typeof allowedEmail !== "string" ||
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(allowedEmail)
  ) {
    throw Error("CLOUD_RUNTIME_CONFIGURATION_INVALID");
  }

  const transportSendMail = createCloudAdminCloudMailTransport({
    enabled: true,
    resendApiKey
  });

  const dbAuthorizeAdmin = createCloudAdminCloudAuthority({
    enabled: true,
    pool,
    allowedEmail
  });

  const pins = createCloudAdminPinRepository(pool);
  const loginService = createCloudAdminLoginService(pool);

  /*
   * Keep the existing Login Flow's environment guard.
   * Never bypass or modify it here.
   *
   * flowOptions supplies existing non-security-specific
   * flow configuration, including its sender configuration.
   * Security-critical dependencies are overridden below.
   */
  const flow = createCloudAdminCloudLoginFlow({
    enabled: true,
    otpSecret,
    cloudRuntimeScope: "PAISARULE_MASTER_ADMIN_CLOUD",
    pool,
    authorizeAdmin: dbAuthorizeAdmin,
    verifyPinRateLimited: input =>
      pins.verifyPinRateLimited(input),
    transportSendMail,
    loginService
  });

  const rateLimit = createCloudAdminRateLimit({
    enabled: true,
    pool
  });

  const handle = createCloudAdminAuthenticationGateway({
    enabled: true,
    teamName,
    audience,
    allowedEmail,
    fetchImpl,
    flow,
    sessionService: loginService,
    csrfSecret,
    rateLimit
  });

  return Object.freeze({
    enabled: true,
    handle
  });
}

module.exports = Object.freeze({
  createCloudAdminCloudRuntime
});