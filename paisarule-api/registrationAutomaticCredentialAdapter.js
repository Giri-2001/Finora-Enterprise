"use strict";

// PAISARULE D390
//
// Internal adapter for registrationAutomaticIntegration.
// No public HTTP route.
//
// Caller owns BEGIN / COMMIT / ROLLBACK.
// All operations use the same PostgreSQL client.
//
// On any failure the caller MUST rollback.
// Never use independently of trusted Registration Final Save.

const {
  transitionVerifiedSelfRegistration
} = require("./registrationSelfRegistrationTransition");

const {
  activateSelfRegisteredOwner
} = require("./registrationSelfRegisteredOwnerActivation");

async function insertVerifiedSelfRegisteredOwnerCredentials({
  client,
  registration,
  passwordHash
} = {}) {

  if (!client || typeof client.query !== "function") {
    throw new Error("DATABASE_CLIENT_REQUIRED");
  }

  if (!registration ||
      typeof registration !== "object") {
    throw new Error("REGISTRATION_REQUIRED");
  }

  // D387: verifies consumed OTP + Intent,
  // locked Business/Branch and reserved username.
  const transitioned =
    await transitionVerifiedSelfRegistration({
      client,
      registration
    });

  if (
    !transitioned ||
    transitioned.status !== "SELF_REGISTRATION_VERIFIED"
  ) {
    throw new Error("SELF_REGISTRATION_NOT_VERIFIED");
  }

  // D389: insert password hash and activate username.
  // Same client, same caller-owned transaction.
  const activated = await activateSelfRegisteredOwner({
    client,
    registrationIntentId: registration.registrationIntentId,
    passwordHash
  });

  if (
    !activated ||
    activated.status !== "CREDENTIAL_INSERTED"
  ) {
    throw new Error("SELF_OWNER_ACTIVATION_UNCONFIRMED");
  }

  // Password hash is intentionally not returned.
  return Object.freeze({
    status: "CREDENTIAL_INSERTED"
  });
}

module.exports = Object.freeze({
  insertVerifiedSelfRegisteredOwnerCredentials
});