"use strict";

/*
 * PAISARULE D127
 * Cloud Admin configuration validation.
 *
 * Does not connect to databases or external services.
 * Does not enable routes or log secret values.
 */

const crypto = require("node:crypto");

const NAMES = Object.freeze({
  TEAM: "PAISARULE_ADMIN_CF_TEAM",
  AUDIENCE: "PAISARULE_ADMIN_CF_AUDIENCE",
  EMAIL: "PAISARULE_ADMIN_ALLOWED_EMAIL",
  CSRF: "PAISARULE_ADMIN_CSRF_SECRET_HEX",
  OTP: "PAISARULE_ADMIN_OTP_SECRET_HEX", RESEND: "PAISARULE_ADMIN_RESEND_API_KEY"
});

const TEAM_PATTERN = /^[a-z0-9-]{3,63}$/;
const AUD_PATTERN = /^[a-f0-9]{64}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HEX_PATTERN = /^[a-f0-9]{64}$/i;

function loadCloudAdminConfig(options = {}) {
  if (options.enabled !== true) {
    return Object.freeze({
      enabled: false
    });
  }

  const env = options.env === undefined
    ? process.env
    : options.env;

  if (
    !env ||
    typeof env !== "object" ||
    Array.isArray(env)
  ) {
    throw Error("CLOUD_ADMIN_ENV_REQUIRED");
  }

  const teamName = env[NAMES.TEAM];
  const audience = env[NAMES.AUDIENCE];
  const allowedEmail = env[NAMES.EMAIL];
  const csrfHex = env[NAMES.CSRF];
  const otpHex = env[NAMES.OTP];
  const resendApiKey = env[NAMES.RESEND];

  if (
    typeof teamName !== "string" ||
    !TEAM_PATTERN.test(teamName) ||
    typeof audience !== "string" ||
    !AUD_PATTERN.test(audience) ||
    typeof allowedEmail !== "string" ||
    !EMAIL_PATTERN.test(allowedEmail) ||
    allowedEmail !== allowedEmail.toLowerCase() ||
    typeof csrfHex !== "string" ||
    !HEX_PATTERN.test(csrfHex) ||
    typeof otpHex !== "string" ||
    !HEX_PATTERN.test(otpHex) ||
    otpHex.toLowerCase() === csrfHex.toLowerCase()
  ) {
    throw Error("CLOUD_ADMIN_ENV_INVALID");
  }

  const csrfSecret = Buffer.from(csrfHex, "hex");
  const otpSecret = Buffer.from(otpHex, "hex");

  if (
    csrfSecret.length !== 32 ||
    otpSecret.length !== 32 ||
    crypto.timingSafeEqual(
      csrfSecret,
      Buffer.alloc(32)
    ) ||
    crypto.timingSafeEqual(
      otpSecret,
      Buffer.alloc(32)
    )
  ) {
    throw Error("CLOUD_ADMIN_CSRF_SECRET_INVALID");
  }

  if (
    typeof resendApiKey !== "string" ||
    !/^re_[A-Za-z0-9_+-]{8,}$/.test(resendApiKey)
  ) {
    throw Error("CLOUD_ADMIN_ENV_INVALID");
  }

  return Object.freeze({
    enabled: true,
    teamName,
    audience,
    allowedEmail,
    csrfSecret,
    otpSecret,
    resendApiKey
  });
}

module.exports = Object.freeze({
  NAMES,
  loadCloudAdminConfig
});