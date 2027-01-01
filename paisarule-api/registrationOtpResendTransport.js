"use strict";

/*
 * PAISARULE BACKEND-ONLY RESEND TRANSPORT.
 *
 * Uses Resend POST https://api.resend.com/emails.
 * No SDK dependency or Electron runtime required.
 *
 * Configuration must be supplied by the trusted
 * backend environment. Never take an API key or
 * sender address from public registration JSON.
 *
 * Resend's HTTP acceptance does not guarantee
 * recipient inbox delivery.
 *
 * The provider response must never be logged here.
 * All failures are reduced to { accepted: false }.
 */

const {
  preparePremiumSecurityEmail
} = require("./paisarulePremiumSecurityEmail.T2.cjs");

const ENDPOINT = "https://api.resend.com/emails";

const MESSAGE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GMAIL =
  /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/i;

const SENDER =
  /^(?:PAISARULE <)?noreply@paisarule\.com>?$/i;

function createRegistrationOtpResendTransport({
  apiKey,
  fetchImpl = globalThis.fetch,
  timeoutMs = 8000
} = {}) {
  if (typeof apiKey !== "string" ||
      !/^re_[^\s]{16,}$/.test(apiKey)) {
    throw new TypeError("RESEND_API_KEY_REQUIRED");
  }

  if (typeof fetchImpl !== "function") {
    throw new TypeError("FETCH_TRANSPORT_REQUIRED");
  }

  if (!Number.isInteger(timeoutMs) ||
      timeoutMs < 1000 ||
      timeoutMs > 15000) {
    throw new TypeError("INVALID_RESEND_TIMEOUT");
  }

  async function sendMail(message) {
    if (!message ||
        typeof message !== "object" ||
        typeof message.from !== "string" ||
        !SENDER.test(message.from) ||
        typeof message.to !== "string" ||
        !GMAIL.test(message.to) ||
        message.to.length > 254 ||
        typeof message.subject !== "string" ||
        message.subject.length < 1 ||
        message.subject.length > 160 ||
        /[\r\n]/.test(message.subject) ||
        typeof message.text !== "string" ||
        message.text.length < 1 ||
        message.text.length > 4096) {
      return Object.freeze({ accepted: false });
    }

    let premiumMessage;

    try {
      premiumMessage = preparePremiumSecurityEmail(message);
    } catch {
      // No provider request was made.
      return Object.freeze({ accepted: false });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(ENDPOINT, {
        method: "POST",
        redirect: "error",
        headers: {
          Authorization: "Bearer " + apiKey,
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify(premiumMessage),
        signal: controller.signal
      });

      // An explicit 4xx response rejects this request.
      // No response, 5xx or malformed success response
      // has an uncertain provider delivery outcome.
      if (!response ||
          !Number.isInteger(response.status)) {
        return Object.freeze({
          accepted: false,
          uncertain: true
        });
      }

      if (response.status >= 400 &&
          response.status < 500) {
        return Object.freeze({ accepted: false });
      }

      if (response.status !== 200 &&
          response.status !== 201 ||
          typeof response.json !== "function") {
        return Object.freeze({
          accepted: false,
          uncertain: true
        });
      }

      const payload = await response.json();

      if (!payload ||
          typeof payload !== "object" ||
          Array.isArray(payload) ||
          typeof payload.id !== "string" ||
          !MESSAGE_ID.test(payload.id)) {
        return Object.freeze({
          accepted: false,
          uncertain: true
        });
      }

      return Object.freeze({
        accepted: true,
        messageId: payload.id
      });
    } catch {
      // The request may have reached Resend before
      // a network error or timeout occurred.
      // Never classify this as a confirmed rejection.
      return Object.freeze({
        accepted: false,
        uncertain: true
      });
    } finally {
      clearTimeout(timer);
    }
  }

  return Object.freeze({ sendMail });
}

module.exports = Object.freeze({
  createRegistrationOtpResendTransport
});