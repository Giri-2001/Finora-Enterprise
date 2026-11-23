"use strict";

// PAISARULE R58-G29-R9-D19
// Internal local login flow composition.
// No HTTP listener, no persistent key storage.
// Explicitly disabled until localhost gateway review.
// Never expose identityProof to the browser.

const {
  createCloudAdminOtpIssuance
} = require("./paisaruleCloudAdminOtpIssuance");

const {
  createCloudAdminOtpProof
} = require("./paisaruleCloudAdminOtpProof");

const {
  createCloudAdminOtpDeliveryOrchestrator
} = require("./paisaruleCloudAdminOtpDeliveryOrchestrator");

const {
  createCloudAdminCloudResendBridge
} = require("./paisaruleCloudAdminCloudResendBridge");

const PIN = /^[0-9]{10}$/;
const OTP = /^[0-9]{6}$/;
const UUID =
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const ADMIN = "paisarule-master-admin";
const SENDER = "noreply@paisarule.com";

function denied() {
  return { success: false, error: "ADMIN_AUTH_DENIED" };
}

function createCloudAdminCloudLoginFlow(options = {}) {
  const enabled = options.enabled === true;

  // No service can issue an OTP until explicitly enabled.
  if (!enabled) {
    return Object.freeze({
      async sendOtp() {
        return {
          success: false,
          error: "LOCAL_LOGIN_DISABLED"
        };
      },
      async verifyAndLogin() {
        return {
          success: false,
          error: "LOCAL_LOGIN_DISABLED"
        };
      }
    });
  }

  if (options.cloudRuntimeScope !==
      "PAISARULE_MASTER_ADMIN_CLOUD") {
    throw Error("CLOUD_RUNTIME_SCOPE_REQUIRED");
  }

  const {
    pool,
    otpSecret,
    authorizeAdmin,
    verifyPinRateLimited,
    transportSendMail,
    loginService
  } = options;

  if (!pool ||
      typeof pool.connect !== "function" ||
      typeof pool.query !== "function" ||
      !Buffer.isBuffer(otpSecret) ||
      otpSecret.length < 32 ||
      typeof authorizeAdmin !== "function" ||
      typeof verifyPinRateLimited !== "function" ||
      typeof transportSendMail !== "function" ||
      !loginService ||
      typeof loginService.login !== "function") {
    throw Error("LOCAL_LOGIN_DEPENDENCIES_REQUIRED");
  }

  const proofService =
    createCloudAdminOtpProof(pool, otpSecret);

  const bridge =
    createCloudAdminCloudResendBridge({
      enabled: true,
      cloudRuntimeScope: "PAISARULE_MASTER_ADMIN_CLOUD",
      sender: SENDER,
      transportSendMail
    });

  async function identityGuard() {
    const authority = await authorizeAdmin();

    if (
      !authority ||
      authority.authorized !== true ||
      authority.role !== "MASTER_ADMIN" ||
      authority.adminId !== ADMIN
    ) {
      throw Error("CLOUD_ADMIN_AUTHORITY_DENIED");
    }

    return authority;
  }

  async function authenticatedAdmin(pin, authority) {
    if (typeof pin !== "string" || !PIN.test(pin)) {
      return null;
    }

    if (!authority ||
        authority.authorized !== true ||
        authority.role !== "MASTER_ADMIN" ||
        authority.adminId !== ADMIN) {
      return null;
    }

    const valid = await verifyPinRateLimited({
      adminId: ADMIN,
      pin
    });

    return valid === true ? authority : null;
  }

  async function sendOtp(input = {}) {
    if (!input || !PIN.test(input.pin || "")) {
      return denied();
    }

    try {
      const authorityFromDatabase = await identityGuard();

      const authority = await authenticatedAdmin(input.pin, authorityFromDatabase);

      if (!authority) return denied();

      const issuance = createCloudAdminOtpIssuance(
        pool,
        otpSecret,
        {
          authorizeAdmin: async () => authority
        }
      );

      const delivery =
        createCloudAdminOtpDeliveryOrchestrator({
          pool,
          issuance,
          bridge,
          enabled: true
        });

      const result = await delivery.issueAndDeliver();

      if (!result ||
          result.success !== true ||
          !UUID.test(result.challengeId || "")) {
        return denied();
      }

      return {
        success: true,
        challengeId: result.challengeId
      };
    } catch {
      return denied();
    }
  }

  async function verifyAndLogin(input = {}) {
    if (!input ||
        !PIN.test(input.pin || "") ||
        !OTP.test(input.otp || "") ||
        !UUID.test(input.challengeId || "")) {
      return denied();
    }

    try {
      const authorityFromDatabase = await identityGuard();

      // Reject wrong PIN before consuming an OTP.
      const authority = await authenticatedAdmin(input.pin, authorityFromDatabase);

      if (!authority) return denied();

      const proof = await proofService.verifyAndIssue({
        challengeId: input.challengeId,
        otp: input.otp
      });

      if (!proof ||
          proof.success !== true ||
          !/^[0-9a-f]{64}$/.test(proof.identityProof || "")) {
        return denied();
      }

      // Proof remains internal. Atomic login consumes it
      // and inserts the server session.
      const session = await loginService.login({
        pin: input.pin,
        identityProof: proof.identityProof
      });

      if (!session ||
          session.success !== true ||
          !/^[0-9a-f]{64}$/.test(session.token || "") ||
          typeof session.sessionId !== "string" ||
          !Number.isFinite(
            new Date(session.expiresAt).getTime()
          )) {
        return denied();
      }

      return {
        success: true,
        token: session.token,
        sessionId: session.sessionId,
        expiresAt: session.expiresAt
      };
    } catch {
      return denied();
    }
  }

  return Object.freeze({
    sendOtp,
    verifyAndLogin
  });
}

module.exports = Object.freeze({
  createCloudAdminCloudLoginFlow
});