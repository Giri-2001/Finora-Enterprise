"use strict";

const {
  createRegistrationOtpResendTransport
} = require("./registrationOtpResendTransport");

const {
  createRegistrationOtpMailAdapter
} = require("./registrationOtpMailAdapter");

const {
  createRegistrationOtpDeliveryOrchestrator
} = require("./registrationOtpDeliveryOrchestrator");

const {
  createRegistrationPremiumOtpMailAdapter
} = require("./registrationPremiumOtpMailAdapter");

const {
  createBrandedResendTransport
} = require("./registrationBrandedResendTransport");

// Existing Mail Adapter requires a bare email address.
// The Resend Transport accepts this same sender.
const SENDER = "noreply@paisarule.com";

/*
 * INTERNAL BACKEND FACTORY ONLY.
 *
 * Credentials must originate from the server environment.
 * No email is sent during construction.
 * No public route is registered by this module.
 *
 * Live activation remains blocked until delivery
 * uncertainty, schema and ingress reviews are complete.
 */

function createRegistrationOtpResendIntegration({
  pool,
  env = process.env,
  fetchImpl,
  issueOtp,
  finalizeDelivery,
  premiumEmail = false
} = {}) {
  if (!env || typeof env !== "object") {
    throw new TypeError("BACKEND_ENV_REQUIRED");
  }

  const apiKey = env.PAISARULE_RESEND_API_KEY;

  const otpSecret =
    env.PAISARULE_REGISTRATION_OTP_SECRET;

  const rateSecret =
    env.PAISARULE_REGISTRATION_RATE_SECRET;

  const tokenSecret =
    env.PAISARULE_REGISTRATION_INTENT_TOKEN_SECRET;

  const secrets = [otpSecret, rateSecret, tokenSecret];

  if (secrets.some(secret =>
      typeof secret !== "string" ||
      Buffer.byteLength(secret, "utf8") < 32)) {
    throw new TypeError("STRONG_OTP_SECRETS_REQUIRED");
  }

  if (new Set(secrets).size !== 3) {
    throw new TypeError("DISTINCT_OTP_SECRETS_REQUIRED");
  }

  if (typeof premiumEmail !== "boolean") {
    throw new TypeError("INVALID_PREMIUM_EMAIL_SWITCH");
  }

  const transportFactory = premiumEmail
    ? createBrandedResendTransport
    : createRegistrationOtpResendTransport;

  const mailAdapterFactory = premiumEmail
    ? createRegistrationPremiumOtpMailAdapter
    : createRegistrationOtpMailAdapter;

  const transport = transportFactory({
    apiKey,
    ...(fetchImpl === undefined ? {} : { fetchImpl })
  });

  const mailAdapter = mailAdapterFactory({
    fromAddress: SENDER,
    sendMail: transport.sendMail
  });

  const orchestrator = createRegistrationOtpDeliveryOrchestrator({
    pool,
    mailAdapter,
    otpSecret,
    rateSecret,
    tokenSecret,
    ...(issueOtp === undefined ? {} : { issueOtp }),
    ...(finalizeDelivery === undefined
      ? {}
      : { finalizeDelivery })
  });

  return Object.freeze({
    send: orchestrator.send
  });
}

module.exports = Object.freeze({
  createRegistrationOtpResendIntegration
});