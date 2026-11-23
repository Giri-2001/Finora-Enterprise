"use strict";

// PAISARULE FAST-TRACK R11
// Adapter between Approval Confirmation Delivery
// and the existing trusted Resend transport.
//
// Disabled by default. No network requests at import.
// Sender must be supplied by trusted server configuration.
// Never take sender or recipient from public configuration.

const SENDER =
  /^[a-z0-9][a-z0-9._+-]*@paisarule\.com$/i;

function createApprovalResendAdapter({
  enabled = false,
  sender,
  transportSendMail
} = {}) {
  if (typeof transportSendMail !== "function") {
    throw new Error("TRUSTED_RESEND_TRANSPORT_REQUIRED");
  }

  if (
    typeof sender !== "string" ||
    sender.length > 254 ||
    !SENDER.test(sender)
  ) {
    throw new Error("VERIFIED_PAISARULE_SENDER_REQUIRED");
  }

  async function sendMail(message) {
    if (enabled !== true) {
      return Object.freeze({
        accepted: false
      });
    }

    if (
      !message ||
      typeof message !== "object" ||
      typeof message.to !== "string" ||
      typeof message.subject !== "string" ||
      typeof message.text !== "string"
    ) {
      return Object.freeze({
        accepted: false
      });
    }

    try {
      const receipt = await transportSendMail({
        from: sender,
        to: message.to,
        subject: message.subject,
        text: message.text
      });

      if (
        receipt &&
        receipt.accepted === true &&
        typeof receipt.messageId === "string"
      ) {
        return Object.freeze({
          accepted: true,
          messageId: receipt.messageId
        });
      }

      if (receipt && receipt.uncertain === true) {
        return Object.freeze({
          accepted: false,
          uncertain: true
        });
      }

      return Object.freeze({
        accepted: false
      });
    } catch {
      return Object.freeze({
        accepted: false,
        uncertain: true
      });
    }
  }

  return Object.freeze({ sendMail });
}

module.exports = Object.freeze({
  createApprovalResendAdapter
});