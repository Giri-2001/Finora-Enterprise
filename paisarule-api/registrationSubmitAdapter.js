"use strict";

const {
  validateRegistrationSubmit,
  validateRegistrationSubmitTransport
} = require("./registrationSubmitHttpContract");

const {
  submitRegistrationApplicationAtomic
} = require("./registrationFinalSaveAtomic");

const {
  recoverRegistrationApplicationAtomic
} = require("./registrationSubmitRecoveryAtomic");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function response(statusCode, data) {
  return Object.freeze({
    statusCode,
    body: Object.freeze(data)
  });
}

function createRegistrationSubmitAdapter(options) {
  if (
    !options ||
    !options.pool ||
    typeof options.pool.connect !== "function"
  ) {
    throw new TypeError("PG_POOL_REQUIRED");
  }

  if (
    typeof options.tokenSecret !== "string" ||
    Buffer.byteLength(options.tokenSecret, "utf8") < 32 ||
    typeof options.rateSecret !== "string" ||
    Buffer.byteLength(options.rateSecret, "utf8") < 32 ||
    options.tokenSecret === options.rateSecret
  ) {
    throw new TypeError("DISTINCT_STRONG_SECRETS_REQUIRED");
  }

  const pool = options.pool;

  // Production defaults to the existing atomic service.
  // Injection is supported for isolated unit tests.
  const submitAtomic =
    options.submitAtomic === undefined
      ? submitRegistrationApplicationAtomic
      : options.submitAtomic;

  if (typeof submitAtomic !== "function") {
    throw new TypeError("ATOMIC_SAVE_REQUIRED");
  }

  const recoverAtomic =
    options.recoverAtomic === undefined
      ? recoverRegistrationApplicationAtomic
      : options.recoverAtomic;

  if (typeof recoverAtomic !== "function") {
    throw new TypeError("ATOMIC_RECOVERY_REQUIRED");
  }

  const tokenSecret = options.tokenSecret;
  const rateSecret = options.rateSecret;

  async function submit(request) {
    const transport = validateRegistrationSubmitTransport(
      request
    );

    if (!transport.ok) {
      return response(400, {
        success: false,
        error: transport.error
      });
    }

    const checked = validateRegistrationSubmit(
      request && request.body
    );

    if (!checked.ok) {
      return response(400, {
        success: false,
        error: checked.error
      });
    }

    let client;
    let discardClient = false;

    try {
      client = await pool.connect();

      if (
        !client ||
        typeof client.query !== "function" ||
        typeof client.release !== "function"
      ) {
        throw new Error("INVALID_PG_CLIENT");
      }

      let outcome = await submitAtomic({
        client,
        ...checked.value,
        tokenSecret,
        rateSecret
      });

      if (outcome && outcome.status === "CONSUMED") {
        // The original save transaction has already
        // rolled back before returning CONSUMED.
        // Recovery cannot create or approve an application.
        outcome = await recoverAtomic({
          client,
          ...checked.value,
          tokenSecret,
          rateSecret
        });
      }

      if (
        outcome &&
        outcome.status === "PENDING" &&
        typeof outcome.registrationIntentId === "string" &&
        outcome.registrationIntentId ===
          checked.value.registrationIntentId &&
        typeof outcome.businessId === "string" &&
        UUID.test(outcome.businessId) &&
        typeof outcome.branchId === "string" &&
        UUID.test(outcome.branchId) &&
        outcome.businessId !== outcome.branchId
      ) {
        return response(201, {
          success: true,
          status: "PENDING",
          registrationIntentId:
            outcome.registrationIntentId,
          businessId: outcome.businessId,
          branchId: outcome.branchId
        });
      }

      if (
        outcome &&
        outcome.status === "INVALID_REQUEST"
      ) {
        return response(400, {
          success: false,
          error: "INVALID_REQUEST"
        });
      }

      if (
        outcome &&
        outcome.status === "UNAUTHORIZED"
      ) {
        return response(401, {
          success: false,
          error: "REGISTRATION_UNAUTHORIZED"
        });
      }

      // Never expose internal OTP, intent or database
      // status details to a public caller.
      return response(409, {
        success: false,
        error: "REGISTRATION_NOT_READY"
      });
    } catch (_) {
      // Do not reuse a connection after an uncertain
      // transaction or failed rollback.
      discardClient = true;
      // Database errors must not result in authorization.
      return response(503, {
        success: false,
        error: "REGISTRATION_SERVICE_UNAVAILABLE"
      });
    } finally {
      if (client && typeof client.release === "function") {
        try {
          if (discardClient) {
            client.release(true);
          } else {
            client.release();
          }
        } catch (_) {
          // Release failure must never expose credentials.
        }
      }
    }
  }

  return Object.freeze({ submit });
}

module.exports = Object.freeze({
  createRegistrationSubmitAdapter
});