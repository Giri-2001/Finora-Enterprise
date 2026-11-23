"use strict";

const {
  validateOtpVerifyInput,
  validateOtpVerifyTransport
} = require("./registrationOtpVerifyHttpContract");

const {
  verifyRegistrationOtpAtomicV2
} = require("./registrationOtpAtomicV2");

/*
 * INTERNAL ADAPTER ONLY.
 *
 * No HTTP listener is registered here.
 * The HTTP layer must enforce its streaming body limit.
 *
 * Atomic V2 owns BEGIN/COMMIT/ROLLBACK.
 * This adapter MUST NOT create a nested transaction.
 *
 * Intent authorization, SENT delivery gate, expiration
 * and OTP failure counters remain inside Atomic V2.
 *
 * Never log or return OTP codes, bearer tokens,
 * database exceptions or provider credentials.
 */

function response(statusCode, status) {
  return Object.freeze({
    statusCode,
    body: Object.freeze({
      success: statusCode === 200,
      status
    })
  });
}

function createRegistrationOtpVerifyAdapter({
  pool,
  otpSecret,
  rateSecret,
  tokenSecret,
  verifyAtomic = verifyRegistrationOtpAtomicV2
} = {}) {
  if (!pool || typeof pool.connect !== "function") {
    throw new TypeError("PG_POOL_REQUIRED");
  }

  if (typeof verifyAtomic !== "function") {
    throw new TypeError("VERIFY_ATOMIC_REQUIRED");
  }

  const secrets = [otpSecret, rateSecret, tokenSecret];

  if (secrets.some(value =>
      typeof value !== "string" ||
      Buffer.byteLength(value, "utf8") < 32)) {
    throw new TypeError("STRONG_SECRETS_REQUIRED");
  }

  if (new Set(secrets).size !== 3) {
    throw new TypeError("DISTINCT_SECRETS_REQUIRED");
  }

  async function submit(request) {
    const transport = validateOtpVerifyTransport({
      method: request && request.method,
      requestTarget: request && request.requestTarget,
      contentType: request && request.contentType,
      bodyBytes: request && request.bodyBytes,
      authorization: request && request.authorization
    });

    if (!transport.ok) {
      return response(400, "INVALID_OTP_REQUEST");
    }

    const input = validateOtpVerifyInput(
      request && request.body
    );

    if (!input.ok) {
      return response(400, "INVALID_OTP_REQUEST");
    }

    let client;

    try {
      client = await pool.connect();

      if (!client ||
          typeof client.query !== "function" ||
          typeof client.release !== "function") {
        throw new Error("INVALID_DB_CLIENT");
      }

      const outcome = await verifyAtomic({
        client,
        registrationIntentId:
          input.value.registrationIntentId,
        email: input.value.email,
        challengeId: input.value.challengeId,
        code: input.value.otpCode,
        otpSecret,
        rateSecret,
        bearerToken: transport.bearerToken,
        tokenSecret
      });

      if (!outcome ||
          typeof outcome.status !== "string") {
        return response(503, "OTP_VERIFY_UNAVAILABLE");
      }

      if (outcome.status === "VERIFIED") {
        return response(200, "OTP_VERIFIED");
      }

      // Do not reveal whether a registration intent,
      // Gmail address or challenge exists.
      if (outcome.status === "LOCKED") {
        return response(429, "OTP_VERIFY_LOCKED");
      }

      if (outcome.status === "INCORRECT") {
        return response(400, "OTP_NOT_VERIFIED");
      }

      // Fail closed for unauthorized, expired,
      // missing, undelivered or revoked challenges.
      return response(400, "OTP_NOT_VERIFIED");
    } catch {
      return response(503, "OTP_VERIFY_UNAVAILABLE");
    } finally {
      if (client && typeof client.release === "function") {
        client.release();
      }
    }
  }

  return Object.freeze({ submit });
}

module.exports = Object.freeze({
  createRegistrationOtpVerifyAdapter
});