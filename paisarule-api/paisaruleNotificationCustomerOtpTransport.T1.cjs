"use strict";

// PAISARULE D469-R2
// Resend branded mail transport.
// Never auto-sends or retries.
// Uses the original, SHA256-verified PAISARULE logo.

const crypto = require("node:crypto");

const ENDPOINT = "https://api.resend.com/emails";
const FROM = "Paisarule <noreply@paisarule.com>";
const REPLY_TO = "girish@paisarule.com";
const CID = "paisarule-official-brand";

const LOGO_HASH =
  "AFC4649D3B70692026554C497DF5A12BE4E54462CBC0EED0E5A4222BE43C7013";

const MAX_LOGO_BYTES = 8 * 1024 * 1024;

const CUSTOMER_EMAIL =
  /^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validateAttachment(attachment) {
  if (
    !attachment ||
    attachment.filename !== "paisarule_official_brand.png" ||
    attachment.content_type !== "image/png" ||
    attachment.content_id !== CID ||
    typeof attachment.content !== "string" ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(attachment.content)
  ) {
    return false;
  }

  if (
    attachment.content.length === 0 ||
    attachment.content.length > Math.ceil(MAX_LOGO_BYTES / 3) * 4
  ) {
    return false;
  }

  let bytes;

  try {
    bytes = Buffer.from(attachment.content, "base64");
  } catch {
    return false;
  }

  if (
    bytes.length === 0 ||
    bytes.length > MAX_LOGO_BYTES ||
    bytes.toString("base64") !== attachment.content
  ) {
    return false;
  }

  const signature = Buffer.from([
    137, 80, 78, 71, 13, 10, 26, 10
  ]);

  if (
    bytes.length < 24 ||
    !bytes.subarray(0, 8).equals(signature)
  ) {
    return false;
  }

  const actualHash = crypto
    .createHash("sha256")
    .update(bytes)
    .digest("hex")
    .toUpperCase();

  return actualHash === LOGO_HASH;
}

function createCustomerBrandedResendTransport({
  apiKey,
  fetchImpl = globalThis.fetch,
  timeoutMs = 8000
} = {}) {
  if (
    typeof apiKey !== "string" ||
    !/^re_[^\s]{16,}$/.test(apiKey)
  ) {
    throw new Error("RESEND_API_KEY_REQUIRED");
  }

  if (typeof fetchImpl !== "function") {
    throw new Error("FETCH_TRANSPORT_REQUIRED");
  }

  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1000 ||
    timeoutMs > 15000
  ) {
    throw new Error("INVALID_RESEND_TIMEOUT");
  }

  async function sendMail(message, attemptKey) {

    if (
      typeof attemptKey !== "string" ||
      !/^[a-f0-9]{64}$/.test(attemptKey)
    ) {
      return Object.freeze({
        accepted: false,
        status: "INVALID_IDEMPOTENCY_KEY"
      });
    }
    if (
      !message ||
      message.from !== FROM ||
      message.reply_to !== REPLY_TO ||
      typeof message.to !== "string" ||
      !CUSTOMER_EMAIL.test(message.to) ||
      message.to.length > 254 ||
      typeof message.subject !== "string" ||
      message.subject.length < 1 ||
      message.subject.length > 160 ||
      /[\r\n]/.test(message.subject) ||
      typeof message.text !== "string" ||
      message.text.length < 1 ||
      typeof message.html !== "string" ||
      !message.html.includes("cid:" + CID) ||
      !Array.isArray(message.attachments) ||
      message.attachments.length !== 1
    ) {
      return Object.freeze({
        accepted: false,
        status: "INVALID_MESSAGE"
      });
    }

    const attachment = message.attachments[0];

    if (!validateAttachment(attachment)) {
      return Object.freeze({
        accepted: false,
        status: "INVALID_BRAND_ATTACHMENT"
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      timeoutMs
    );

    try {
      const response = await fetchImpl(ENDPOINT, {
        method: "POST",
        redirect: "error",
        headers: {
          Authorization: "Bearer " + apiKey,
          "Content-Type": "application/json",
          Accept: "application/json",
          "Idempotency-Key": "paisarule-customer-consent-otp-" + attemptKey
        },
        body: JSON.stringify({
          from: message.from,
          to: [message.to],
          reply_to: message.reply_to,
          subject: message.subject,
          text: message.text,
          html: message.html,
          attachments: [{
            filename: attachment.filename,
            content: attachment.content,
            content_type: attachment.content_type,
            content_id: attachment.content_id
          }]
        }),
        signal: controller.signal
      });

      // A timeout or conflict is not proof that
      // the provider did not accept the message.

      if (
        response &&
        [408,409].includes(response.status)
      ) {
        return Object.freeze({
          accepted: false,
          uncertain: true,
          status: "DELIVERY_UNCERTAIN"
        });
      }

      if (
        response &&
        response.status >= 400 &&
        response.status < 500
      ) {
        return Object.freeze({
          accepted: false,
          status: "PROVIDER_REJECTED"
        });
      }

      if (
        !response ||
        (response.status !== 200 &&
         response.status !== 201) ||
        typeof response.json !== "function"
      ) {
        return Object.freeze({
          accepted: false,
          uncertain: true,
          status: "DELIVERY_UNCERTAIN"
        });
      }

      const result = await response.json();

      if (
        !result ||
        typeof result.id !== "string" ||
        !UUID.test(result.id)
      ) {
        return Object.freeze({
          accepted: false,
          uncertain: true,
          status: "DELIVERY_UNCERTAIN"
        });
      }

      return Object.freeze({
        accepted: true,
        messageId: result.id,
        status: "PROVIDER_ACCEPTED"
      });
    } catch {
      return Object.freeze({
        accepted: false,
        uncertain: true,
        status: "DELIVERY_UNCERTAIN"
      });
    } finally {
      clearTimeout(timer);
    }
  }

  return Object.freeze({ sendMail });
}

module.exports = Object.freeze({
  createCustomerBrandedResendTransport
});