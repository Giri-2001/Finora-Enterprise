"use strict";

const { normalizeGmail } =
  require("./registrationOtpVerification");

/*
 * INTERNAL EMAIL TRANSPORT CONTRACT.
 *
 * sendMail must be supplied by a trusted backend
 * provider integration. It is not an HTTP client field.
 *
 * The provider acceptance receipt is NOT evidence
 * that Gmail delivered the message to the inbox.
 *
 * Never log the OTP, the recipient, provider keys
 * or the provider's raw error response.
 *
 * This module never updates delivery_status.
 * Only the separate trusted delivery orchestrator
 * may invoke registrationOtpDeliveryEvidenceAtomic.
 */

const RECEIPT = /^[\x21-\x7e]{1,256}$/;

function createRegistrationOtpMailAdapter({
  fromAddress,
  sendMail
} = {}) {
  if (typeof sendMail !== "function") {
    throw new TypeError("TRUSTED_MAIL_TRANSPORT_REQUIRED");
  }

  if (
    typeof fromAddress !== "string" ||
    fromAddress.length > 254 ||
    !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i
      .test(fromAddress)
  ) {
    throw new TypeError("VALID_SENDER_REQUIRED");
  }

  async function deliver({ email, otpCode } = {}) {
    const recipient = normalizeGmail(email);

    if (!recipient ||
        typeof otpCode !== "string" ||
        !/^[0-9]{6}$/.test(otpCode)) {
      return Object.freeze({
        status: "INVALID_DELIVERY_INPUT"
      });
    }

    const message = Object.freeze({
      from: fromAddress,
      to: recipient,
      subject: "PAISARULE - Gmail Verification Code",
      text:
        "Your PAISARULE verification code is: " +
        otpCode +
        "\n\nThis code expires in 10 minutes." +
        "\nDo not share this code with anyone."
    });

    let result;

    try {
      result = await sendMail(message);
    } catch {
      // A transport exception may occur after the
      // provider already received the message.
      // Treat the delivery outcome as uncertain.
      return Object.freeze({
        status: "DELIVERY_UNCERTAIN"
      });
    }

    // Preserve an uncertain provider outcome.
    // Never convert it into confirmed failure.
    if (result && result.uncertain === true) {
      return Object.freeze({
        status: "DELIVERY_UNCERTAIN"
      });
    }

    // Success must be explicitly acknowledged by
    // the trusted provider transport.
    if (!result ||
        result.accepted !== true ||
        typeof result.messageId !== "string" ||
        !RECEIPT.test(result.messageId) ||
        /[\r\n]/.test(result.messageId)) {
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
  createRegistrationOtpMailAdapter
});