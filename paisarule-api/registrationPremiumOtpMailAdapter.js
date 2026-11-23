"use strict";

// PAISARULE D474
// Registration OTP -> Premium branded message adapter.
// No real network calls, DB writes or auto-start.
// Preserves existing delivery result contract.

const { normalizeGmail } =
  require("./registrationOtpVerification");

const { createPremiumOtpEmail } =
  require("./registrationPremiumOtpEmail");

const RECEIPT = /^[\x21-\x7e]{1,256}$/;

function createRegistrationPremiumOtpMailAdapter({
  fromAddress,
  sendMail,
  expiresInMinutes = 10
} = {}) {
  if (
    fromAddress !== "noreply@paisarule.com" ||
    typeof sendMail !== "function"
  ) {
    throw new TypeError("TRUSTED_PREMIUM_MAIL_TRANSPORT_REQUIRED");
  }

  if (
    !Number.isInteger(expiresInMinutes) ||
    expiresInMinutes !== 10
  ) {
    throw new TypeError("REGISTRATION_OTP_EXPIRY_MISMATCH");
  }

  async function deliver({ email, otpCode } = {}) {
    const recipient = normalizeGmail(email);

    if (
      !recipient ||
      typeof otpCode !== "string" ||
      !/^[0-9]{6}$/.test(otpCode)
    ) {
      return Object.freeze({
        status: "INVALID_DELIVERY_INPUT"
      });
    }

    let message;

    try {
      message = {
        ...createPremiumOtpEmail({
          type: "REGISTRATION_VERIFY",
          code: otpCode,
          expiresInMinutes
        }),
        to: recipient
      };
    } catch {
      return Object.freeze({
        status: "DELIVERY_FAILED"
      });
    }

    let result;

    try {
      result = await sendMail(message);
    } catch {
      return Object.freeze({
        status: "DELIVERY_UNCERTAIN"
      });
    }

    if (result && result.uncertain === true) {
      return Object.freeze({
        status: "DELIVERY_UNCERTAIN"
      });
    }

    if (
      !result ||
      result.accepted !== true ||
      typeof result.messageId !== "string" ||
      !RECEIPT.test(result.messageId)
    ) {
      return Object.freeze({
        status: "DELIVERY_FAILED"
      });
    }

    return Object.freeze({
      status: "PROVIDER_ACCEPTED",
      providerMessageId: result.messageId
    });
  }

  return Object.freeze({ deliver });
}

module.exports = Object.freeze({
  createRegistrationPremiumOtpMailAdapter
});