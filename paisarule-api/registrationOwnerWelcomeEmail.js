"use strict";

// PAISARULE C5-T2-R13-J5-F2-R3
// Pure email composition. NO network, DB, or email sending.
// Setup URL must be created by a future authenticated,
// one-time, expiring Owner activation service.

const { URL } = require("node:url");

function requiredText(value, label, maxLength) {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > maxLength ||
    value.trim() !== value ||
    /[\r\n\x00-\x1f\x7f]/.test(value)
  ) {
    throw new Error("INVALID_" + label);
  }

  return value;
}

function validateSetupUrl(value) {
  if (typeof value !== "string" || value.length > 700) {
    throw new Error("INVALID_SETUP_URL");
  }

  let url;

  try {
    url = new URL(value);
  } catch {
    throw new Error("INVALID_SETUP_URL");
  }

  const keys = [...url.searchParams.keys()];

  if (
    url.protocol !== "https:" ||
    url.hostname !== "paisarule.com" ||
    url.port !== "" ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== "/setup-password" ||
    url.hash !== "" ||
    keys.length !== 1 ||
    keys[0] !== "token" ||
    !/^[A-Za-z0-9_-]{32,256}$/.test(
      url.searchParams.get("token") || ""
    )
  ) {
    throw new Error("INVALID_SETUP_URL");
  }

  return url.toString();
}

function createOwnerWelcomeEmail(input) {
  if (!input || typeof input !== "object" ||
      Array.isArray(input)) {
    throw new Error("INVALID_WELCOME_INPUT");
  }

  if (input.approvalStatus !== "APPROVED") {
    throw new Error("OWNER_APPROVAL_REQUIRED");
  }

  const businessName = requiredText(
    input.businessName, "BUSINESS_NAME", 120
  );

  const branchName = requiredText(
    input.branchName, "BRANCH_NAME", 120
  );

  const username = requiredText(
    input.username, "USERNAME", 80
  );

  const setupUrl = validateSetupUrl(input.setupUrl);

  const text = [
    "Congratulations!",
    "",
    "Welcome to PAISARULE.",
    "",
    "Your business registration has been approved.",
    "",
    "Business Name: " + businessName,
    "Branch Name: " + branchName,
    "Username: " + username,
    "Approval Status: APPROVED",
    "",
    "Create your own secure login password:",
    setupUrl,
    "",
    "After setting your password, sign in using your",
    "username and password to access your Reception.",
    "",
    "Never share your password or setup link.",
    "If you did not request this registration,",
    "contact PAISARULE support.",
    "",
    "PAISARULE",
    "Secure Business Management"
  ].join("\n");

  return Object.freeze({
    from: "PAISARULE <noreply@paisarule.com>",
    subject: "PAISARULE - Your Business Registration Is Approved",
    text
  });
}

module.exports = Object.freeze({
  createOwnerWelcomeEmail
});