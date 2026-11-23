"use strict";

// PAISARULE_C_ADMIN_R25_B
// Dedicated Master Admin Email OTP delivery adapter.
// Trusted backend transport only. No public route.

const OTP = /^[0-9]{6}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function createCloudAdminEmailOtpAdapter(options = {}) {
  const { sendMail, fromAddress } = options;

  if (typeof sendMail !== "function") {
    throw new Error("TRUSTED_MAIL_TRANSPORT_REQUIRED");
  }

  if (typeof fromAddress !== "string" ||
      !EMAIL.test(fromAddress) || fromAddress.length > 254) {
    throw new Error("VALID_FROM_ADDRESS_REQUIRED");
  }

  async function deliver(input = {}) {
    const { email, otpCode, verified } = input;

    if (verified !== true ||
        typeof email !== "string" ||
        !EMAIL.test(email) || email.length > 254 ||
        typeof otpCode !== "string" ||
        !OTP.test(otpCode)) {
      return { success: false, error: "DELIVERY_DENIED" };
    }

    const message = {
      from: fromAddress,
      to: email,
      subject: "PAISARULE Master Admin Login OTP",
      text: [
        "PAISARULE Master Control Center",
        "",
        "Your verification code is: " + otpCode,
        "",
        "This code expires in 5 minutes.",
        "Do not share this code with anyone.",
        "If you did not request this login, ignore this email."
      ].join("\n")
    };

    try {
      const result = await sendMail(message);
      if (!result || result.success !== true) {
        return { success: false, error: "MAIL_NOT_CONFIRMED" };
      }
      return { success: true };
    } catch {
      return { success: false, error: "MAIL_DELIVERY_FAILED" };
    }
  }

  return Object.freeze({ deliver });
}

module.exports = { createCloudAdminEmailOtpAdapter };