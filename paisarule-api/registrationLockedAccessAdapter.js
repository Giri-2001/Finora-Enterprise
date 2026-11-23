"use strict";

// PAISARULE D393
//
// Internal adapter for registrationAutomaticIntegration.
//
// This confirms LOCKED registration only.
// It does NOT create a paid subscription,
// start a trial, or authorize business-data writes.
//
// All SQL uses the caller-owned transaction.

const {
  verifyLockedSelfRegisteredOwner
} = require("./registrationLockedAccessVerification");

async function confirmNewRegistrationLocked({
  client,
  registration
} = {}) {
  const result = await verifyLockedSelfRegisteredOwner({
    client,
    registration
  });

  if (
    !result ||
    result.status !== "LOCKED_REGISTRATION_VERIFIED"
  ) {
    throw new Error("REGISTRATION_LOCKED_STATE_UNCONFIRMED");
  }

  // Compatibility with the existing integration
  // callback contract. This means access is LOCKED,
  // NOT that a subscription is active.
  return Object.freeze({
    status: "SUBSCRIPTION_ACCESS_LOCKED"
  });
}

module.exports = Object.freeze({
  confirmNewRegistrationLocked
});