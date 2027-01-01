"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const CID = "paisarule-official-brand";

const LOGO_HASH =
  "AFC4649D3B70692026554C497DF5A12BE4E54462CBC0EED0E5A4222BE43C7013";

const localLogo = path.join(
  __dirname,
  "branding",
  "paisarule_official_brand.png"
);

const logoPath = fs.existsSync(localLogo)
  ? localLogo
  : path.join(
      __dirname,
      "..",
      "branding",
      "paisarule_official_brand.png"
    );

const OTP_SUBJECTS = new Set([
  "PAISARULE - Secure Device Logout OTP",
  "PAISARULE - Password Recovery OTP",
  "PAISARULE Master Admin Login OTP",
  "PAISARULE Master Admin Email Verification",
  "PAISARULE - Gmail Verification Code"
]);

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function renderText(value) {
  return escapeHtml(value)
    .replace(/\r\n/g,"\n")
    .replace(/\n/g,"<br>");
}

function preparePremiumSecurityEmail(message) {
  const logo = fs.readFileSync(logoPath);

  const actualHash = crypto.createHash("sha256")
    .update(logo)
    .digest("hex")
    .toUpperCase();

  if (actualHash !== LOGO_HASH) {
    throw Error("ORIGINAL_LOGO_IDENTITY_MISMATCH");
  }

  const text = message.text;

  const codes = OTP_SUBJECTS.has(message.subject)
    ? [...text.matchAll(/(?<![0-9])[0-9]{6}(?![0-9])/g)]
    : [];

  const verifiedCode = codes.length === 1
    ? codes[0]
    : null;

  const body = verifiedCode
    ? `
<p style="font-size:17px;line-height:1.6;color:#526077">
${renderText(text.slice(0,verifiedCode.index))}
</p>
<table role="presentation" align="center" cellpadding="0" cellspacing="0"
 style="margin:14px auto;border-collapse:collapse">
<tr>
<td align="center"
 style="background:#f4f6fb;border:2px solid #d6a52b;border-radius:10px;padding:14px 26px;font-family:Arial,Helvetica,sans-serif;font-size:38px;letter-spacing:6px;font-weight:bold;color:#071638">
${verifiedCode[0]}
</td>
</tr>
</table>
<p style="font-size:16px;line-height:1.8;color:#526077">
${renderText(text.slice(verifiedCode.index + 6))}
</p>`
    : `
<p style="font-size:17px;line-height:1.8;color:#526077">
${renderText(text)}
</p>`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
</head>
<body style="margin:0;padding:16px 10px;background:#eef1f8;font-family:Arial,Helvetica,sans-serif;color:#17233a">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%"
 style="max-width:600px;margin:auto;background:#ffffff;border-collapse:collapse">
<tr>
<td align="center" style="background:#071638;padding:22px 18px">
<img src="cid:${CID}" alt="PAISARULE Official Logo" width="132" height="132"
 style="display:block;width:132px;height:132px;border-radius:50%;margin:0 auto 12px;border:0">
<div style="font-size:26px;font-weight:bold;color:#ffffff;letter-spacing:3px">
PAISARULE
</div>
<div style="font-size:16px;color:#edc65e;letter-spacing:1px;margin-top:10px">
${verifiedCode ? "SECURE EMAIL VERIFICATION" : "ACCOUNT SECURITY"}
</div>
</td>
</tr>
<tr>
<td style="padding:24px 24px;text-align:center">
<h2 style="margin:0 0 14px;color:#071638;font-size:26px">
${escapeHtml(message.subject)}
</h2>
${body}
</td>
</tr>
<tr>
<td align="center" style="background:#f4f6fa;padding:18px 16px;font-size:16px;line-height:1.6;color:#526077">
<strong>PAISARULE Support Team</strong>
<div>Feedback, Support &amp; General Enquiries</div>
<a href="mailto:girish@paisarule.com" style="color:#173a86">
girish@paisarule.com
</a>
<div>
<a href="https://paisarule.com" style="color:#173a86">paisarule.com</a>
</div>
</td>
</tr>
</table>
</body>
</html>`;

  return {
    from: "PAISARULE <noreply@paisarule.com>",
    to: [message.to],
    subject: message.subject,
    text,
    html,
    attachments: [{
      filename: "paisarule_official_brand.png",
      content: logo.toString("base64"),
      content_type: "image/png",
      content_id: CID
    }]
  };
}

module.exports = Object.freeze({
  preparePremiumSecurityEmail
});