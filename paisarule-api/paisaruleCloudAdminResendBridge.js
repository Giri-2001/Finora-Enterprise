"use strict";

// PAISARULE_C_ADMIN_R27_B
// Internal delivery bridge. Disabled by default.
// Does not generate OTP or access the database.

const { createApprovalResendAdapter } =
  require("./registrationApprovalResendAdapter");
const { createCloudAdminEmailOtpAdapter } =
  require("./paisaruleCloudAdminEmailOtpAdapter");

const RECEIPT = /^[\x21-\x7e]{1,256}$/;

function createCloudAdminResendBridge(options = {}) {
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
    transportSendMail
  });

  const adminMail = createCloudAdminEmailOtpAdapter({
    fromAddress: sender,
    sendMail: async (message) => {
      const receipt = await resend.sendMail(message);

      const accepted = Boolean(
        receipt && receipt.accepted === true &&
        receipt.uncertain !== true &&
        typeof receipt.messageId === "string" &&
        RECEIPT.test(receipt.messageId)
      );

      return { success: accepted };
    }
  });

  async function deliver(input) {
    if (enabled !== true) {
      return Object.freeze({
        success: false, error: "DELIVERY_DISABLED"
      });
    }
    return adminMail.deliver(input);
  }

  return Object.freeze({ deliver });
}

module.exports = { createCloudAdminResendBridge };