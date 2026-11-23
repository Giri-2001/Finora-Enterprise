"use strict";

// PAISARULE D515-R81
// Internal automatic registration adapter.
// Not an HTTP endpoint. Never authorizes public ingress.

const {
  validateAutomaticRegistrationSubmit
} = require("./registrationAutomaticSubmitContract");

const {
  executeAutomaticRegistrationIntegration
} = require("./registrationAutomaticIntegration");

const {
  confirmNewRegistrationLocked
} = require("./registrationLockedAccessAdapter");

function response(statusCode, body) {
  return Object.freeze({
    statusCode,
    body: Object.freeze(body)
  });
}

function createRegistrationAutomaticSubmitAdapter({
  pool,
  tokenSecret,
  rateSecret,
  executeIntegration = executeAutomaticRegistrationIntegration,
  initializeSubscription = confirmNewRegistrationLocked
} = {}) {

  if (!pool || typeof pool.connect !== "function") {
    throw new TypeError("PG_POOL_REQUIRED");
  }

  if (
    typeof tokenSecret !== "string" ||
    Buffer.byteLength(tokenSecret, "utf8") < 32 ||
    typeof rateSecret !== "string" ||
    Buffer.byteLength(rateSecret, "utf8") < 32 ||
    tokenSecret === rateSecret
  ) {
    throw new TypeError("DISTINCT_STRONG_SECRETS_REQUIRED");
  }

  if (
    typeof executeIntegration !== "function" ||
    typeof initializeSubscription !== "function"
  ) {
    throw new TypeError("TRUSTED_ADAPTER_REQUIRED");
  }

  async function submit(request) {
    const checked = validateAutomaticRegistrationSubmit(
      request && request.body
    );

    if (!checked.ok) {
      return response(400, {
        success: false,
        error: checked.error
      });
    }

    try {
      const result = await executeIntegration({
        pool,
        finalSaveArgs: {
          ...checked.value.finalSaveArgs,
          tokenSecret,
          rateSecret
        },
        password: checked.value.password,
        confirmPassword: checked.value.confirmPassword,
        initializeSubscription
      });

      if (
        result &&
        result.success === true &&
        result.status === "REGISTRATION_COMMITTED" &&
        result.registrationIntentId ===
          checked.value.finalSaveArgs.registrationIntentId
      ) {
        return response(201, {
          success: true,
          status: "SELF_REGISTERED",
          registrationIntentId: result.registrationIntentId,
          accessStatus: "LOCKED"
        });
      }

      return response(409, {
        success: false,
        error: "REGISTRATION_NOT_READY"
      });

    } catch (_) {
      return response(503, {
        success: false,
        error: "REGISTRATION_SERVICE_UNAVAILABLE"
      });
    }
  }

  return Object.freeze({ submit });
}

module.exports = Object.freeze({
  createRegistrationAutomaticSubmitAdapter
});