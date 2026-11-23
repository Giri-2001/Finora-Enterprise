"use strict";

const {
  randomBytes,
  randomInt,
  createHmac,
  timingSafeEqual
} = require("node:crypto");

const OTP_VALIDITY_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

function digest(secret, email, salt, code) {
  if (typeof secret !== "string" || secret.length < 32) {
    throw new Error("OTP_SECRET_NOT_CONFIGURED");
  }

  return createHmac("sha256", secret)
    .update(JSON.stringify([
      "PAISARULE_REGISTRATION_V1",
      email,
      salt,
      code
    ]))
    .digest("hex");
}

function createOtp({ email, secret, now = Date.now() }) {
  if (!Number.isSafeInteger(now) || now < 0) {
    throw new Error("INVALID_TIME");
  }

  if (typeof email !== "string") {
    throw new Error("INVALID_EMAIL");
  }

  const normalizedEmail = email.trim().toLowerCase();

  if (!/^[a-z0-9._%+-]+@gmail\.com$/.test(normalizedEmail)) {
    throw new Error("INVALID_GMAIL");
  }

  const code = String(randomInt(0, 1000000)).padStart(6, "0");
  const salt = randomBytes(16).toString("hex");

  return {
    // Transient delivery value; never persist or log this code.
    code,
    record: {
      email: normalizedEmail,
      salt,
      codeDigest: digest(secret, normalizedEmail, salt, code),
      issuedAt: now,
      expiresAt: now + OTP_VALIDITY_MS,
      resendAfter: now + OTP_RESEND_COOLDOWN_MS,
      attempts: 0,
      consumed: false
    }
  };
}

function verifyOtp({
  record,
  code,
  secret,
  now = Date.now()
}) {
  if (
    !record ||
    !Number.isSafeInteger(now) ||
    now < 0 ||
    !Number.isSafeInteger(record.expiresAt) ||
    !Number.isSafeInteger(record.attempts) ||
    record.attempts < 0 ||
    typeof record.email !== "string" ||
    typeof record.salt !== "string" ||
    typeof record.codeDigest !== "string"
  ) {
    return { status: "INVALID_RECORD", record };
  }

  if (record.consumed === true) {
    return { status: "ALREADY_USED", record };
  }

  if (now >= record.expiresAt) {
    return { status: "EXPIRED", record };
  }

  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    return { status: "LOCKED", record };
  }

  const candidate =
    typeof code === "string" && /^[0-9]{6}$/.test(code)
      ? code
      : "INVALID_CODE";

  const expected = Buffer.from(record.codeDigest, "hex");
  const actual = Buffer.from(
    digest(secret, record.email, record.salt, candidate),
    "hex"
  );

  const valid =
    expected.length === 32 &&
    actual.length === 32 &&
    timingSafeEqual(expected, actual);

  if (valid) {
    return {
      status: "VERIFIED",
      record: { ...record, consumed: true }
    };
  }

  const attempts = record.attempts + 1;

  return {
    status: attempts >= OTP_MAX_ATTEMPTS
      ? "LOCKED"
      : "INCORRECT",
    record: { ...record, attempts }
  };
}

function canResend(record, now = Date.now()) {
  return Boolean(
    record &&
    record.consumed !== true &&
    Number.isSafeInteger(now) &&
    Number.isSafeInteger(record.expiresAt) &&
    Number.isSafeInteger(record.resendAfter) &&
    now < record.expiresAt &&
    now >= record.resendAfter &&
    record.attempts < OTP_MAX_ATTEMPTS
  );
}

module.exports = {
  OTP_VALIDITY_MS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_MAX_ATTEMPTS,
  createOtp,
  verifyOtp,
  canResend
};