"use strict";

const { isIP } = require("node:net");
const { normalizeGmail } =
  require("./registrationOtpVerification");

const { issueRegistrationOtpV2 } =
  require("./registrationOtpUnifiedV2");

const { finalizeRegistrationOtpDelivery } =
  require("./registrationOtpDeliveryEvidenceAtomic");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const TOKEN = /^[a-f0-9]{64}$/;
const CODE = /^[0-9]{6}$/;

function result(status, extras = {}) {
  return Object.freeze({
    status,
    ...extras
  });
}

/*
 * INTERNAL SERVER ORCHESTRATOR ONLY.
 *
 * Never call directly using untrusted HTTP body values.
 * trustedIp is verified by a separate trusted ingress.
 *
 * Flow:
 * 1. Intent-authorized V2 OTP issuance transaction.
 * 2. Release issuance DB client.
 * 3. Trusted mail provider acceptance.
 * 4. Exact request/challenge delivery evidence update.
 *
 * Never hold a DB transaction during external mail I/O.
 *
 * Provider acceptance is NOT proof of inbox delivery.
 *
 * If mail was attempted but evidence cannot be finalized,
 * return DELIVERY_CONFIRMATION_PENDING. Never claim SENT
 * or automatically resend the same OTP.
 *
 * Only a separate, authenticated recovery process may
 * reconcile uncertain delivery outcomes.
 *
 * No OTP or bearer token in public results.
 */

function createRegistrationOtpDeliveryOrchestrator({
  pool,
  mailAdapter,
  otpSecret,
  rateSecret,
  tokenSecret,
  issueOtp = issueRegistrationOtpV2,
  finalizeDelivery = finalizeRegistrationOtpDelivery
} = {}) {
  if (!pool || typeof pool.connect !== "function") {
    throw new TypeError("PG_POOL_REQUIRED");
  }

  if (!mailAdapter ||
      typeof mailAdapter.deliver !== "function") {
    throw new TypeError("MAIL_ADAPTER_REQUIRED");
  }

  for (const secret of [
    otpSecret,
    rateSecret,
    tokenSecret
  ]) {
    if (typeof secret !== "string" ||
        Buffer.byteLength(secret, "utf8") < 32) {
      throw new TypeError("STRONG_SECRETS_REQUIRED");
    }
  }

  if (new Set([
    otpSecret,
    rateSecret,
    tokenSecret
  ]).size !== 3) {
    throw new TypeError("DISTINCT_SECRETS_REQUIRED");
  }

  if (typeof issueOtp !== "function" ||
      typeof finalizeDelivery !== "function") {
    throw new TypeError("OTP_SERVICES_REQUIRED");
  }

  async function checkoutAndCall(callback) {
    let client;

    try {
      client = await pool.connect();

      if (!client ||
          typeof client.query !== "function" ||
          typeof client.release !== "function") {
        throw new Error("INVALID_PG_CLIENT");
      }

      return await callback(client);
    } finally {
      if (client && typeof client.release === "function") {
        client.release();
      }
    }
  }

  async function send({
    registrationIntentId,
    email,
    bearerToken,
    trustedIp
  } = {}) {
    const gmail = normalizeGmail(email);

    if (!gmail ||
        !UUID.test(registrationIntentId || "") ||
        !TOKEN.test(bearerToken || "") ||
        typeof trustedIp !== "string" ||
        !isIP(trustedIp)) {
      return result("INVALID_REQUEST");
    }

    let issued;

    try {
      issued = await checkoutAndCall(client =>
        issueOtp({
          client,
          registrationIntentId,
          email: gmail,
          trustedIp,
          otpSecret,
          rateSecret,
          bearerToken,
          tokenSecret
        })
      );
    } catch {
      return result("OTP_ISSUANCE_UNAVAILABLE");
    }

    if (!issued ||
        issued.status !== "ISSUED") {
      // Do not disclose details of intent authorization,
      // lock state or the database.
      return result("OTP_REQUEST_NOT_ACCEPTED");
    }

    if (!UUID.test(issued.requestId || "") ||
        !UUID.test(issued.challengeId || "") ||
        issued.registrationIntentId !== registrationIntentId ||
        !CODE.test(issued.otpCode || "")) {
      return result("OTP_ISSUANCE_UNAVAILABLE");
    }

    let mail;

    try {
      mail = await mailAdapter.deliver({
        email: gmail,
        otpCode: issued.otpCode
      });
    } catch {
      mail = { status: "DELIVERY_FAILED" };
    }

    const accepted =
      mail &&
      mail.status === "PROVIDER_ACCEPTED";

    const validReceipt =
      accepted &&
      typeof mail.providerMessageId === "string" &&
      mail.providerMessageId.length > 0 &&
      mail.providerMessageId.length <= 256 &&
      /^[\x21-\x7e]+$/.test(mail.providerMessageId);

    // Unknown provider outcome is uncertain, not a
    // confirmed rejection. Do not finalize as FAILED.
    if (accepted && !validReceipt) {
      return result("DELIVERY_CONFIRMATION_PENDING");
    }

    if (!accepted &&
        (!mail || mail.status !== "DELIVERY_FAILED")) {
      return result("DELIVERY_CONFIRMATION_PENDING");
    }

    let evidence;

    try {
      evidence = await checkoutAndCall(client =>
        finalizeDelivery({
          client,
          registrationIntentId,
          requestId: issued.requestId,
          challengeId: issued.challengeId,
          outcome: accepted ? "SENT" : "FAILED",
          providerMessageId:
            accepted ? mail.providerMessageId : null
        })
      );
    } catch {
      return result("DELIVERY_CONFIRMATION_PENDING");
    }

    if (!evidence ||
        evidence.status !== "FINALIZED" ||
        evidence.deliveryStatus !==
          (accepted ? "SENT" : "FAILED")) {
      return result("DELIVERY_CONFIRMATION_PENDING");
    }

    if (!accepted) {
      return result("DELIVERY_UNAVAILABLE");
    }

    return result("OTP_SENT", {
      challengeId: issued.challengeId,
      expiresInSeconds: 600,
      resendAfterSeconds: 60
    });
  }

  return Object.freeze({ send });
}

module.exports = Object.freeze({
  createRegistrationOtpDeliveryOrchestrator
});