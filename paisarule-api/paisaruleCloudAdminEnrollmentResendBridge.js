"use strict";

// PAISARULE_C_ADMIN_R44_B_F1
// Enrollment email only. Login OTP is untouched.
// Original transport receipt is validated before normalization.

const {
  createApprovalResendAdapter
} = require("./registrationApprovalResendAdapter");

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP = /^[0-9]{6}$/;
const RECEIPT = /^[\x21-\x7e]{1,256}$/;

function createCloudAdminEnrollmentResendBridge(options = {}) {
  const {
    enabled = false,
    sender,
    transportSendMail
  } = options;

  if (typeof transportSendMail !== "function") {
    throw Error("TRUSTED_RESEND_TRANSPORT_REQUIRED");
  }

  const resend = createApprovalResendAdapter({
    enabled: enabled === true,
    sender,
    transportSendMail: async message => {
      const raw = await transportSendMail(message);

      // Preserve fail-closed behavior before the adapter
      // can normalize or discard uncertainty metadata.
      const accepted = Boolean(
        raw &&
        raw.accepted === true &&
        raw.uncertain !== true &&
        typeof raw.messageId === "string" &&
        RECEIPT.test(raw.messageId)
      );

      if (!accepted) {
        return {
          accepted: false,
          uncertain: true
        };
      }

      return {
        accepted: true,
        uncertain: false,
        messageId: raw.messageId
      };
    }
  });

  async function deliver(input = {}) {
    if (enabled !== true) {
      return { success: false, error: "DELIVERY_DISABLED" };
    }

    if (!input || typeof input !== "object") {
      return { success: false, error: "INVALID_INPUT" };
    }

    const { email, otpCode } = input;

    if (typeof email !== "string" ||
        !EMAIL.test(email) ||
        email.length > 254 ||
        typeof otpCode !== "string" ||
        !OTP.test(otpCode)) {
      return { success: false, error: "INVALID_ENROLLMENT_OTP" };
    }

    const message = {
      from: sender,
      to: email,
      subject: "PAISARULE Master Admin Email Verification",
      text: [
        "PAISARULE Master Control Center",
        "",
        "Verify ownership of your Master Admin email.",
        "",
        "Your email verification code is: " + otpCode,
        "",
        "This code expires in 5 minutes.",
        "Do not share this code with anyone.",
        "If you did not request email verification,",
        "ignore this message."
      ].join("\n")
    };

    try {
      const receipt = await resend.sendMail(message);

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
          error: "DELIVERY_NOT_CONFIRMED"
        };
      }

      return { success: true };
    } catch {
      return { success: false, error: "DELIVERY_FAILED" };
    }
  }

  return Object.freeze({ deliver });
}

module.exports = {
  createCloudAdminEnrollmentResendBridge
};