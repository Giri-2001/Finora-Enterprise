"use strict";

// PAISARULE D379
//
// Trusted internal transaction coordinator.
// Not a public registration endpoint.
//
// Each callback must use the supplied PostgreSQL
// client, without opening a second transaction.
//
// This module does not independently verify OTP,
// provision records, or grant subscription access.
// Those responsibilities require reviewed adapters.

async function executeAutomaticRegistrationTransaction({
  pool,
  authorizeAndConsumeOtp,
  createRegistration,
  createOwnerCredentials,
  initializeSubscription
} = {}) {

  if (!pool || typeof pool.connect !== "function") {
    throw new Error("DATABASE_POOL_REQUIRED");
  }

  const steps = [
    authorizeAndConsumeOtp,
    createRegistration,
    createOwnerCredentials,
    initializeSubscription
  ];

  if (steps.some((step) => typeof step !== "function")) {
    throw new Error("REGISTRATION_STEPS_REQUIRED");
  }

  const client = await pool.connect();

  let open = false;

  try {
    await client.query("BEGIN");
    open = true;

    const otp = await authorizeAndConsumeOtp(client);

    if (!otp || otp.status !== "OTP_CONSUMED") {
      throw new Error("OTP_NOT_AUTHORIZED");
    }

    const registration = await createRegistration(client);

    if (
      !registration ||
      registration.status !== "REGISTRATION_CREATED" ||
      typeof registration.registrationIntentId !== "string"
    ) {
      throw new Error("REGISTRATION_NOT_CREATED");
    }

    const credentials = await createOwnerCredentials(
      client,
      registration.registrationIntentId
    );

    if (
      !credentials ||
      credentials.status !== "CREDENTIAL_INSERTED"
    ) {
      throw new Error("OWNER_CREDENTIAL_NOT_CREATED");
    }

    const subscription = await initializeSubscription(
      client,
      registration.registrationIntentId
    );

    if (
      !subscription ||
      subscription.status !== "SUBSCRIPTION_ACCESS_LOCKED"
    ) {
      throw new Error("SUBSCRIPTION_ACCESS_NOT_LOCKED");
    }

    await client.query("COMMIT");
    open = false;

    return Object.freeze({
      success: true,
      status: "REGISTRATION_COMMITTED",
      registrationIntentId: registration.registrationIntentId
    });

  } catch {
    if (open) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Fail closed: never report success.
      }
    }

    return Object.freeze({
      success: false,
      status: "REGISTRATION_FAILED_OR_UNCONFIRMED"
    });

  } finally {
    client.release();
  }
}

module.exports = Object.freeze({
  executeAutomaticRegistrationTransaction
});