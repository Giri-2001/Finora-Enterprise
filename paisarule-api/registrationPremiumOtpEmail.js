"use strict";

// PAISARULE D471
// Premium OTP mail composer only.
// No real sending, DB access or auto-start.
// The verified OTP must be supplied by trusted code.

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const LOGO_PATH = path.resolve(
  __dirname,
  "..",
  "branding",
  "paisarule_official_brand.png"
);

const LOGO_HASH =
  "AFC4649D3B70692026554C497DF5A12BE4E54462CBC0EED0E5A4222BE43C7013";

const CID = "paisarule-official-brand";
const FROM = "PAISARULE <noreply@paisarule.com>";
const CONTACT = "girish@paisarule.com";

const MAIL_TYPES = Object.freeze({
  REGISTRATION_VERIFY: {
    title: "Gmail Verification Code",
    heading: "Verify Your Email Address",
    description: "Use this code to verify your email for PAISARULE business registration."
  },
  ADMIN_EMAIL_VERIFY: {
    title: "Master Admin Email Verification",
    heading: "Verify Your Admin Email",
    description: "Use this code to verify your PAISARULE Master Control Center email."
  },
  ADMIN_LOGIN: {
    title: "Master Admin Login OTP",
    heading: "Secure Admin Login",
    description: "Use this code to complete your PAISARULE Master Control Center login."
  }
});

function createPremiumOtpEmail({
  type,
  code,
  expiresInMinutes = 10
} = {}) {
  if (!Object.prototype.hasOwnProperty.call(
    MAIL_TYPES, type
  )) {
    throw new Error("INVALID_OTP_EMAIL_TYPE");
  }

  if (
    typeof code !== "string" ||
    !/^[0-9]{6}$/.test(code)
  ) {
    throw new Error("INVALID_OTP_CODE");
  }

  if (
    !Number.isInteger(expiresInMinutes) ||
    expiresInMinutes < 1 ||
    expiresInMinutes > 30
  ) {
    throw new Error("INVALID_OTP_EXPIRY");
  }

  const image = fs.readFileSync(LOGO_PATH);

  const actualHash = crypto
    .createHash("sha256")
    .update(image)
    .digest("hex")
    .toUpperCase();

  if (actualHash !== LOGO_HASH) {
    throw new Error("ORIGINAL_LOGO_IDENTITY_MISMATCH");
  }

  const template = MAIL_TYPES[type];
  const minutes = expiresInMinutes;

  const text = [
    "PAISARULE",
    "",
    template.heading,
    "",
    template.description,
    "",
    `Your verification code: ${code}`,
    "",
    `This code expires in ${minutes} minutes.`,
    "Do not share this code with anyone.",
    "",
    "If you did not request this code,",
    "you can safely ignore this email.",
    "",
    "Support & Feedback:",
    CONTACT,
    "",
    "PAISARULE Team",
    "https://paisarule.com"
  ].join("\n");

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport"
 content="width=device-width,initial-scale=1">
</head>
<body style="margin:0;padding:16px 10px;background:#eef1f8;font-family:Arial,Helvetica,sans-serif;color:#17233a">

<table role="presentation" cellpadding="0"
 cellspacing="0" width="100%"
 style="max-width:600px;margin:auto;background:#ffffff;border-collapse:collapse">

<tr>
<td align="center"
 style="background:#071638;padding:22px 18px">

<img src="cid:${CID}"
 alt="PAISARULE Official Logo"
 width="132" height="132"
 style="display:block;width:132px;height:132px;border-radius:50%;margin:0 auto 12px;border:0">

<div style="font-size:26px;font-weight:bold;color:#ffffff;letter-spacing:3px">
PAISARULE
</div>

<div style="font-size:16px;color:#edc65e;letter-spacing:1px;margin-top:10px">
SECURE EMAIL VERIFICATION
</div>

</td>
</tr>

<tr>
<td style="padding:24px 24px;text-align:center">

<h2 style="margin:0 0 14px;color:#071638;font-size:26px">
${template.heading}
</h2>

<p style="font-size:17px;line-height:1.6;color:#526077">
${template.description}
</p>

<p style="font-size:16px;color:#526077;margin-top:18px">
YOUR ONE-TIME VERIFICATION CODE
</p>

<table role="presentation" align="center"
 cellpadding="0" cellspacing="0"
 style="margin:14px auto;border-collapse:collapse">
<tr>
<td align="center"
 style="background:#f4f6fb;border:2px solid #d6a52b;border-radius:10px;padding:14px 26px;font-family:Arial,Helvetica,sans-serif;font-size:38px;letter-spacing:6px;font-weight:bold;color:#071638">
${code}
</td>
</tr>
</table>

<p style="font-size:16px;color:#526077">
This code expires in
<strong>${minutes} minutes</strong>.
</p>

<p style="margin-top:16px;font-size:16px;line-height:1.8;color:#8a4a27">
For your security, never share this code with anyone,
including PAISARULE support staff.
</p>

<p style="margin-top:16px;font-size:16px;line-height:1.7;color:#526077">
If you did not request this code, you can safely ignore this email.
</p>

</td>
</tr>

<tr>
<td align="center"
 style="background:#f4f6fa;padding:18px 16px;font-size:16px;line-height:1.6;color:#526077">

<strong>PAISARULE Support Team</strong>
<div>Feedback, Support &amp; General Enquiries</div>

<a href="mailto:${CONTACT}"
 style="color:#173a86">
${CONTACT}
</a>

<div>
<a href="https://paisarule.com"
 style="color:#173a86">
paisarule.com
</a>
</div>

</td>
</tr>

</table>
</body>
</html>`;

  return Object.freeze({
    from: FROM,
    reply_to: CONTACT,
    subject: `PAISARULE - ${template.title}`,
    text,
    html,
    attachments: Object.freeze([{
      filename: "paisarule_official_brand.png",
      content: image.toString("base64"),
      content_type: "image/png",
      content_id: CID
    }])
  });
}

module.exports = Object.freeze({
  createPremiumOtpEmail
});