"use strict";

// PAISARULE D382
// Internal integration foundation, NOT a public API route.
//
// All database callbacks MUST use the same client.
// Only this coordinator owns BEGIN / COMMIT / ROLLBACK.
//
// No production provisioning adapters are connected.
// Current approval schema cannot yet support auto activation.

const {
  submitRegistrationApplicationAtomic
} = require("./registrationFinalSaveAtomic");

const {
  prepareAutomaticOwnerPassword
} = require("./registrationAutomaticOwnerPassword");

const {
  insertVerifiedSelfRegisteredOwnerCredentials
} = require("./registrationAutomaticCredentialAdapter");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function executeAutomaticRegistrationIntegration({
  pool,
  finalSaveArgs,
  password,
  confirmPassword,
  insertOwnerCredentials = insertVerifiedSelfRegisteredOwnerCredentials,
  initializeSubscription,
  finalSave = submitRegistrationApplicationAtomic
} = {}) {

  if (!pool || typeof pool.connect !== "function") {
    throw new Error("DATABASE_POOL_REQUIRED");
  }

  if (
    !finalSaveArgs ||
    typeof finalSaveArgs !== "object" ||
    typeof finalSave !== "function" ||
    typeof insertOwnerCredentials !== "function" ||
    typeof initializeSubscription !== "function"
  ) {
    throw new Error("TRUSTED_REGISTRATION_ADAPTERS_REQUIRED");
  }

  // Validate and hash before connecting to PostgreSQL.
  const prepared = await prepareAutomaticOwnerPassword({
    password,
    confirmPassword
  });

  if (prepared.success !== true) {
    return Object.freeze({
      success: false,
      status: prepared.status
    });
  }

  let client;
  let transactionStarted = false;

  try {
    client = await pool.connect();

    await client.query("BEGIN");
    transactionStarted = true;

    // Existing verified Gmail OTP + business profile +
    // username reservation + OTP/intent consumption.
    //
    // Its internal BEGIN/COMMIT/ROLLBACK are disabled.
    const saved = await finalSave({
      ...finalSaveArgs,
      client,
      externalTransaction: true
    });

    if (
      !saved ||
      saved.status !== "PENDING" ||
      typeof saved.registrationIntentId !== "string" ||
      !UUID.test(saved.registrationIntentId) ||
      saved.registrationIntentId.toLowerCase() !==
        String(finalSaveArgs.registrationIntentId || "").toLowerCase() ||
      typeof saved.businessId !== "string" ||
      !UUID.test(saved.businessId) ||
      typeof saved.branchId !== "string" ||
      !UUID.test(saved.branchId)
    ) {
      throw new Error("FINAL_SAVE_NOT_CONFIRMED");
    }

    // Business/Branch provisioning is owned by Final Save.

    const credentials = await insertOwnerCredentials({
      client,
      registration: saved,
      passwordHash: prepared.passwordHash
    });

    if (
      !credentials ||
      credentials.status !== "CREDENTIAL_INSERTED"
    ) {
      throw new Error("CREDENTIALS_NOT_CONFIRMED");
    }

    const access = await initializeSubscription({
      client,
      registration: saved
    });

    if (
      !access ||
      access.status !== "SUBSCRIPTION_ACCESS_LOCKED"
    ) {
      throw new Error("SUBSCRIPTION_LOCK_NOT_CONFIRMED");
    }

    await client.query("COMMIT");
    transactionStarted = false;

    // No password, passwordHash, OTP, bearer token,
    // or subscription entitlement is returned.
    return Object.freeze({
      success: true,
      status: "REGISTRATION_COMMITTED",
      registrationIntentId: saved.registrationIntentId
    });

  } catch {
    if (transactionStarted && client) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Never claim success after uncertain rollback.
      }
    }

    return Object.freeze({
      success: false,
      status: "REGISTRATION_FAILED_OR_UNCONFIRMED"
    });

  } finally {
    if (client) {
      client.release();
    }
  }
}

module.exports = Object.freeze({
  executeAutomaticRegistrationIntegration
});