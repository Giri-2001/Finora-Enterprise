"use strict";

// PAISARULE R58-G29-R9-D25
// Dedicated Master Admin LOGIN OTP delivery.
// No HTTP listener. No direct network call.
// Transport is injected from a trusted local backend.
// Disabled by default.

const OTP = /^[0-9]{6}$/;
const RECEIPT = /^[\x21-\x7e]{1,256}$/;

const ADMIN_EMAIL = "d.girishkumar4171@gmail.com";
const SENDER = "noreply@paisarule.com";

function createCloudAdminCloudResendBridge(options = {}) {
  const enabled = options.enabled === true;

  if (!enabled) {
    return Object.freeze({
      async deliver() {
        return {
          success: false,
          error: "LOGIN_DELIVERY_DISABLED"
        };
      }
    });
  }

  if (options.cloudRuntimeScope !== "PAISARULE_MASTER_ADMIN_CLOUD") {
    throw Error("CLOUD_RESEND_BRIDGE_SCOPE_REQUIRED");
  }

  if (typeof options.transportSendMail !== "function") {
    throw Error("TRUSTED_RESEND_TRANSPORT_REQUIRED");
  }

  async function deliver(input = {}) {
    if (!input ||
        input.verified !== true ||
        input.email !== ADMIN_EMAIL ||
        typeof input.otpCode !== "string" ||
        !OTP.test(input.otpCode)) {
      return {
        success: false,
        error: "INVALID_LOGIN_OTP_DELIVERY"
      };
    }

    const message = {
      from: SENDER,
      to: ADMIN_EMAIL,
      subject: "PAISARULE Master Admin Login OTP",
      text: [
        "PAISARULE Master Control Center",
        "",
        "Your Master Admin login verification code is:",
        input.otpCode,
        "",
        "This code expires in 5 minutes.",
        "Do not share this code with anyone.",
        "",
        "If you did not attempt to sign in,",
        "ignore this message."
      ].join("\n")
    };

    try {
      const receipt =
        await options.transportSendMail(message);

      const accepted = Boolean(
        receipt &&
        receipt.accepted === true &&
        receipt.uncertain !== true &&
        typeof receipt.messageId === "string" &&
        RECEIPT.test(receipt.messageId)
      );

      if (!accepted) {
        return {
          success: false,
          error: "LOGIN_DELIVERY_NOT_CONFIRMED"
        };
      }

      // Never return OTP, provider ID or API credentials.
      return { success: true };
    } catch {
      return {
        success: false,
        error: "LOGIN_DELIVERY_NOT_CONFIRMED"
      };
    }
  }

  return Object.freeze({ deliver });
}

module.exports = Object.freeze({
  createCloudAdminCloudResendBridge
});