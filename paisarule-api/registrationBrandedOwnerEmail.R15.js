"use strict";

// PAISARULE D467
// Pure email composition with original brand image.
// No database writes, email sends or automatic delivery.

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const {
  createOwnerWelcomeEmail
} = require("./registrationOwnerWelcomeEmail");

const CONTACT = "girish@paisarule.com";
const FROM = "PAISARULE <noreply@paisarule.com>";
const CID = "paisarule-official-brand";

const LOGO_SHA256 =
  "AFC4649D3B70692026554C497DF5A12BE4E54462CBC0EED0E5A4222BE43C7013";

const LOGO_PATH = path.resolve(
  __dirname,
  "branding", "paisarule_official_brand.png"
);

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function requiredText(value, maxLength) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.trim() !== value ||
    value.length > maxLength ||
    /[\x00-\x1f\x7f]/.test(value)
  ) {
    throw new Error("INVALID_EMAIL_FIELD");
  }
  return value;
}

function loadOriginalLogo() {
  const bytes = fs.readFileSync(LOGO_PATH);

  const hash = crypto
    .createHash("sha256")
    .update(bytes)
    .digest("hex")
    .toUpperCase();

  if (hash !== LOGO_SHA256) {
    throw new Error("OFFICIAL_BRAND_LOGO_MISMATCH");
  }

  return {
    filename: "paisarule_official_brand.png",
    content: bytes.toString("base64"),
    content_type: "image/png",
    content_id: CID
  };
}

function layout(title, body) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:24px 10px;background:#eef1f8;font-family:Arial,sans-serif;color:#17233a">
<table role="presentation" cellpadding="0" cellspacing="0"
 style="width:100%;max-width:600px;margin:auto;background:#ffffff;border-collapse:collapse">
<tr>
<td align="center" style="background:#071638;padding:30px 18px">
<img src="cid:${CID}" alt="PAISARULE Official Logo"
 width="132" height="132"
 style="display:block;width:132px;height:132px;border:0;border-radius:50%;margin:0 auto 15px">
<div style="font-size:24px;font-weight:bold;color:#ffffff;letter-spacing:3px">PAISARULE</div>
<div style="font-size:12px;color:#edc65e;margin-top:12px;letter-spacing:1px">
${escapeHtml(title)}
</div>
</td>
</tr>
<tr>
<td style="padding:30px 26px;font-size:15px;line-height:1.75">
${body}
</td>
</tr>
<tr>
<td align="center" style="background:#f4f6fa;padding:22px;font-size:13px;line-height:1.9;color:#526077">
<strong>PAISARULE Support Team</strong><br>
Feedback, Support &amp; General Enquiries<br>
<a href="mailto:${CONTACT}" style="color:#173a86">${CONTACT}</a><br>
<a href="https://paisarule.com" style="color:#173a86">paisarule.com</a>
</td>
</tr>
</table>
</body>
</html>`;
}

function createBrandedOwnerEmail(input) {
  if (!input || typeof input !== "object" ||
      Array.isArray(input)) {
    throw new Error("INVALID_EMAIL_INPUT");
  }

  const decision = input.decision;

  if (decision !== "APPROVED" && decision !== "REJECTED") {
    throw new Error("INVALID_REGISTRATION_DECISION");
  }

  const owner = requiredText(input.ownerName, 120);
  const business = requiredText(input.businessName, 120);
  const branch = requiredText(input.branchName, 120);
  const username = requiredText(input.username, 80);

  let subject;
  let text;
  let body;

  if (decision === "APPROVED") {

    if (input.declineReason !== undefined &&
        input.declineReason !== null) {
      throw new Error("APPROVAL_DECLINE_REASON_FORBIDDEN");
    }

    // Preserve the existing, validated setup-link contract.
    const approved = createOwnerWelcomeEmail({
      approvalStatus: "APPROVED",
      businessName: business,
      branchName: branch,
      username,
      setupUrl: input.setupUrl
    });

    const setupUrl = input.setupUrl;

    subject = approved.subject;
    text = `Dear ${owner},\n\n` +
      approved.text +
      `\n\nFor feedback, support or any questions, contact:\n` +
      `${CONTACT}\n\nYou may reply directly to this email.`;

    body = `
<p>Dear <strong>${escapeHtml(owner)}</strong>,</p>
<p>Congratulations! Your business registration with
<strong>PAISARULE</strong> has been approved.</p>
<div style="background:#f4f6fb;padding:18px;border-radius:9px">
<strong>Business:</strong> ${escapeHtml(business)}<br>
<strong>Branch:</strong> ${escapeHtml(branch)}<br>
<strong>Username:</strong> ${escapeHtml(username)}<br>
<strong>Status:</strong> APPROVED
</div>
<p>Complete your secure account setup by creating a password.</p>
<p style="text-align:center;margin:28px 0">
<a href="${escapeHtml(setupUrl)}"
 style="display:inline-block;background:#d6a52b;color:#111827;text-decoration:none;padding:14px 24px;border-radius:8px;font-weight:bold">
Create My Password
</a>
</p>
<p style="font-size:13px;color:#59677d">
This setup link is valid for 24 hours from issuance and can be used only once.
Never share this link, your password or your OTP.
</p>
<p>Welcome to PAISARULE.</p>`;
  } else {
    // No password setup link may appear in rejection mail.
    if (input.setupUrl !== undefined) {
      throw new Error("REJECTED_SETUP_LINK_FORBIDDEN");
    }

    const declineReason = requiredText(input.declineReason, 500);

    if (declineReason.length < 10) {
      throw new Error("REJECTION_REASON_REQUIRED");
    }

    subject = "PAISARULE - Business Registration Update";

    // declineReason is explicitly owner-visible. Never include internal notes.
    text = `Dear ${owner},\n\n` +
      `Thank you for your interest in PAISARULE.\n\n` +
      `After reviewing your application, we are unable ` +
      `to approve your business registration at this time.\n\n` +
      `Business: ${business}\n` +
      `Branch: ${branch}\n` +
      `Status: REJECTED\n` +
      `Reason: ${declineReason}\n\n` +
      `For questions or feedback, contact ${CONTACT}.\n` +
      `You may reply directly to this email.\n\n` +
      `PAISARULE Support Team`;

    body = `
<p>Dear <strong>${escapeHtml(owner)}</strong>,</p>
<p>Thank you for your interest in PAISARULE.</p>
<p>After reviewing your application, we are unable to
approve your business registration at this time.</p>
<div style="background:#f4f6fb;padding:18px;border-radius:9px">
<strong>Business:</strong> ${escapeHtml(business)}<br>
<strong>Branch:</strong> ${escapeHtml(branch)}<br>
<strong>Status:</strong> REJECTED<br>
<strong>Reason:</strong> ${escapeHtml(declineReason)}
</div>
<p>If you need clarification or would like to provide feedback,
please contact our support team.</p>`;
  }

  return Object.freeze({
    from: FROM,
    reply_to: CONTACT,
    subject,
    text,
    html: layout(
      decision === "APPROVED"
        ? "BUSINESS REGISTRATION APPROVED"
        : "BUSINESS REGISTRATION UPDATE",
      body
    ),
    attachments: Object.freeze([loadOriginalLogo()])
  });
}

function createBrandedActivatedConfirmation(input) {

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw new Error("INVALID_CONFIRMATION_INPUT");
  }

  const allowed = new Set([
    "ownerName",
    "businessName",
    "branchName",
    "username",
    "decision"
  ]);

  if (
    Object.keys(input).some(
      key => !allowed.has(key)
    ) ||
    input.decision !== "APPROVED"
  ) {
    throw new Error("INVALID_CONFIRMATION_FIELDS");
  }

  const owner = requiredText(input.ownerName, 120);
  const business = requiredText(input.businessName, 120);
  const branch = requiredText(input.branchName, 120);
  const username = requiredText(input.username, 80);

  // Do not allow user-controlled profile fields
  // to resemble setup URLs in confirmation mail.

  for (const value of [
    owner, business, branch, username
  ]) {

    if (
      /https?:\/\/|\/setup-password|create my password/i
        .test(value)
    ) {
      throw new Error("UNSAFE_CONFIRMATION_PROFILE");
    }
  }

  const subject =
    "PAISARULE - Account Registration Confirmed";

  const text = [
    `Dear ${owner},`,
    "",
    "Your PAISARULE business registration is approved.",
    "",
    `Business: ${business}`,
    `Branch: ${branch}`,
    `Username: ${username}`,
    "Registration Status: APPROVED",
    "",
    "Your account password has already been created.",
    "This email does not change your password or login session.",
    "",
    "Please use your existing credentials when login is available.",
    "Never share your password or OTP.",
    "",
    `For support, contact ${CONTACT}.`,
    "",
    "PAISARULE Support Team"
  ].join("\n");

  const body = `
<p>Dear <strong>${escapeHtml(owner)}</strong>,</p>
<p>Your business registration with
<strong>PAISARULE</strong> is approved.</p>

<div style="background:#f4f6fb;padding:18px;border-radius:9px">
<strong>Business:</strong> ${escapeHtml(business)}<br>
<strong>Branch:</strong> ${escapeHtml(branch)}<br>
<strong>Username:</strong> ${escapeHtml(username)}<br>
<strong>Status:</strong> APPROVED
</div>

<p>Your account password has already been created.</p>

<p>This email confirms your registration approval.
It does not change your password or login session.</p>

<p>Please use your existing credentials when login is available.</p>

<p style="font-size:13px;color:#59677d">
Never share your password or OTP.
</p>`;

  return Object.freeze({

    from: FROM,

    reply_to: CONTACT,

    subject,

    text,

    html: layout(
      "BUSINESS REGISTRATION CONFIRMED",
      body
    ),

    attachments: Object.freeze([
      loadOriginalLogo()
    ])
  });
}

module.exports = Object.freeze({
  createBrandedOwnerEmail,
  createBrandedActivatedConfirmation
});