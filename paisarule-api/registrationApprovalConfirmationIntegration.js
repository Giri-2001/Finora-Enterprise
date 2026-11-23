"use strict";

// PAISARULE FAST-TRACK R12
//
// Manual approval confirmation pipeline.
//
// No auto-start, HTTP listener or automatic sending.
// No password setup, invitation creation or approval write.
//
// Trusted server must supply:
// - Authorized DB pool
// - Admin authentication callback
// - Trusted sender address
// - Resend transport callback
//
// Disabled unless enabled === true.
// Production / Railway mounting remains separate.

const {
  loadApprovedRegistration,
  claimApprovalConfirmation,
  finalizeApprovalConfirmation
} = require("./registrationApprovalConfirmationRepository");

const {
  createApprovalConfirmationDelivery
} = require("./registrationApprovalConfirmationDelivery");

const {
  createApprovalResendAdapter
} = require("./registrationApprovalResendAdapter");

const {
  createApprovalConfirmationHttpRoute
} = require("./registrationApprovalConfirmationHttpRoute");

function createApprovalConfirmationIntegration({
  enabled = false,
  pool,
  authenticateAdmin,
  sender,
  transportSendMail
} = {}) {
  if (
    !pool ||
    typeof pool.query !== "function" ||
    typeof authenticateAdmin !== "function" ||
    typeof transportSendMail !== "function"
  ) {
    throw new Error(
      "TRUSTED_INTEGRATION_DEPENDENCIES_REQUIRED"
    );
  }

  const adapter = createApprovalResendAdapter({
    enabled,
    sender,
    transportSendMail
  });

  const delivery = createApprovalConfirmationDelivery({
    enabled,

    loadApprovedRegistration: ({ registrationIntentId }) =>
      loadApprovedRegistration({
        pool,
        registrationIntentId
      }),

    claimConfirmation: ({
      registrationIntentId,
      expectedStatus,
      nextStatus
    }) =>
      claimApprovalConfirmation({
        pool,
        registrationIntentId,
        expectedStatus,
        nextStatus
      }),

    sendMail: adapter.sendMail,

    finalizeConfirmation: ({
      registrationIntentId,
      expectedStatus,
      nextStatus,
      providerMessageId
    }) =>
      finalizeApprovalConfirmation({
        pool,
        registrationIntentId,
        expectedStatus,
        nextStatus,
        providerMessageId
      })
  });

  const handler = createApprovalConfirmationHttpRoute({
    enabled,
    authenticateAdmin,
    deliver: delivery.deliver
  });

  return Object.freeze({
    handler
  });
}

module.exports = Object.freeze({
  createApprovalConfirmationIntegration
});