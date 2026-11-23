"use strict";

/*
 * PAISARULE D136
 * Dedicated Cloud Admin Resend transport.
 *
 * Disabled by default.
 * Uses existing registrationOtpResendTransport.
 * Never prints the API key or email content.
 */

const {
  createRegistrationOtpResendTransport
} = require("./registrationOtpResendTransport");

function createCloudAdminCloudMailTransport(options = {}) {
  if (options.enabled !== true) {
    return async function disabledTransport() {
      return Object.freeze({ accepted: false });
    };
  }

  const { resendApiKey } = options;

  if (
    typeof resendApiKey !== "string" ||
    !/^re_[A-Za-z0-9_+-]{8,}$/.test(resendApiKey)
  ) {
    throw Error("CLOUD_ADMIN_RESEND_CONFIG_INVALID");
  }

  const transport = createRegistrationOtpResendTransport({
    apiKey: resendApiKey
  });

  if (!transport || typeof transport.sendMail !== "function") {
    throw Error("CLOUD_ADMIN_RESEND_TRANSPORT_INVALID");
  }

  return async function transportSendMail(message) {
    if (
      !message ||
      typeof message !== "object" ||
      Array.isArray(message)
    ) {
      return Object.freeze({ accepted: false });
    }

    try {
      const result = await transport.sendMail(message);

      if (result?.uncertain === true) {
        return Object.freeze({
          accepted: false,
          uncertain: true
        });
      }

      if (
        result?.accepted === true &&
        typeof result.messageId === "string" &&
        /^[\x21-\x7e]{1,256}$/.test(result.messageId)
      ) {
        return Object.freeze({
          accepted: true,
          messageId: result.messageId
        });
      }

      return Object.freeze({
        accepted: false,
        uncertain: result?.accepted === true
      });
    } catch {
      return Object.freeze({
        accepted: false,
        uncertain: true
      });
    }
  };
}

module.exports = Object.freeze({
  createCloudAdminCloudMailTransport
});