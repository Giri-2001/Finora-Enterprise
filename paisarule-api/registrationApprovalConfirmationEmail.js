"use strict";

// PAISARULE FAST-TRACK R7
// Pure approval confirmation email template.
// No database, network request, token or password setup.
// This module does NOT send email.

function requiredText(value, field, maxLength) {
  if (
    typeof value !== "string" ||
    value.trim().length < 2 ||
    value.trim().length > maxLength ||
    /[\r\n<>]/.test(value)
  ) {
    throw new Error(`INVALID_${field}`);
  }

  return value.trim();
}

function createApprovalConfirmationEmail({
  approvalStatus,
  businessName,
  ownerName
} = {}) {
  if (approvalStatus !== "APPROVED") {
    throw new Error("APPROVED_STATUS_REQUIRED");
  }

  const business = requiredText(
    businessName,
    "BUSINESS_NAME",
    100
  );

  const owner = requiredText(
    ownerName,
    "OWNER_NAME",
    100
  );

  const subject =
    "PAISARULE - Business Registration Approved";

  const text = [
    `Dear ${owner},`,
    "",
    "Greetings from PAISARULE.",
    "",
    "We are pleased to inform you that your",
    "business registration has been approved.",
    "",
    `Business Name: ${business}`,
    "Registration Status: APPROVED",
    "",
    "Your registration approval is confirmed.",
    "Account activation and login access are",
    "separate steps and are not yet confirmed",
    "by this email.",
    "",
    "Please do not share passwords or OTPs",
    "with anyone.",
    "",
    "Regards,",
    "PAISARULE Team",
    "paisarule.com"
  ].join("\n");

  return Object.freeze({
    subject,
    text
  });
}

module.exports = Object.freeze({
  createApprovalConfirmationEmail
});