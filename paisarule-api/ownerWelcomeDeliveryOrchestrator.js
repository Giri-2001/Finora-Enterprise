"use strict";

// PAISARULE J5-F2-R10
//
// Internal delivery orchestration contract.
// No HTTP routes, DB pool, Resend API key or auto-start.
//
// This module cannot send anything until a trusted
// caller explicitly supplies the required functions
// and enables delivery after setup endpoint readiness.
//
// The caller must separately implement:
// - authenticated, isolated DB invitation issuance
// - atomic NOT_SENT -> SENDING claim
// - terminal delivery status persistence
// - manual recovery for failed/uncertain invitations
//
// Never auto-retry: provider acceptance can be
// uncertain after a network timeout.

const {
  createOwnerWelcomeEmail
} = require("./registrationOwnerWelcomeEmail");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MESSAGE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createOwnerWelcomeDeliveryOrchestrator({
  enabled = false,
  activationReady = false,
  issueInvitation,
  claimDelivery,
  sendMail,
  finalizeDelivery
} = {}) {
  for (const fn of [
    issueInvitation,
    claimDelivery,
    sendMail,
    finalizeDelivery
  ]) {
    if (typeof fn !== "function") {
      throw new Error("TRUSTED_DELIVERY_DEPENDENCY_REQUIRED");
    }
  }

  async function deliver({
    authorized,
    registrationIntentId
  } = {}) {
    if (
      enabled !== true ||
      activationReady !== true
    ) {
      return Object.freeze({
        success: false,
        status: "DELIVERY_DISABLED"
      });
    }

    if (authorized !== true) {
      return Object.freeze({
        success: false,
        status: "ADMIN_AUTHORIZATION_REQUIRED"
      });
    }

    if (
      typeof registrationIntentId !== "string" ||
      !UUID.test(registrationIntentId)
    ) {
      return Object.freeze({
        success: false,
        status: "INVALID_REGISTRATION_INTENT_ID"
      });
    }

    let invitation;

    try {
      invitation = await issueInvitation({
        authorized: true,
        registrationIntentId
      });
    } catch {
      return Object.freeze({
        success: false,
        status: "ISSUANCE_UNCONFIRMED"
      });
    }

    if (
      !invitation ||
      invitation.success !== true ||
      invitation.status !== "INVITATION_CREATED" ||
      invitation.registrationIntentId !==
        registrationIntentId
    ) {
      return Object.freeze({
        success: false,
        status: "INVITATION_NOT_CREATED"
      });
    }

    // The setup token exists at this point.
    // If later steps fail, NEVER blindly issue again.
    let message;

    try {
      message = createOwnerWelcomeEmail({
        approvalStatus: "APPROVED",
        businessName: invitation.businessName,
        branchName: invitation.branchName,
        username: invitation.username,
        setupUrl: invitation.setupUrl
      });
    } catch {
      return Object.freeze({
        success: false,
        status: "INVITATION_NEEDS_RECOVERY"
      });
    }

    let claimed = false;

    try {
      claimed = await claimDelivery({
        registrationIntentId,
        expectedStatus: "NOT_SENT",
        nextStatus: "SENDING"
      });
    } catch {
      // A concurrent worker may have claimed it.
      // Never send without confirmed ownership.
      claimed = false;
    }

    if (claimed !== true) {
      return Object.freeze({
        success: false,
        status: "DELIVERY_CLAIM_UNCONFIRMED"
      });
    }

    let receipt;

    try {
      receipt = await sendMail({
        ...message,
        to: invitation.email
      });
    } catch {
      receipt = {
        accepted: false,
        uncertain: true
      };
    }

    let deliveryStatus = "DELIVERY_FAILED";
    let providerMessageId = null;

    if (
      receipt &&
      receipt.accepted === true &&
      typeof receipt.messageId === "string" &&
      MESSAGE_ID.test(receipt.messageId)
    ) {
      deliveryStatus = "PROVIDER_ACCEPTED";
      providerMessageId = receipt.messageId;
    } else if (
      !receipt ||
      receipt.uncertain === true ||
      receipt.accepted === true
    ) {
      deliveryStatus = "DELIVERY_UNCERTAIN";
    }

    try {
      const saved = await finalizeDelivery({
        registrationIntentId,
        expectedStatus: "SENDING",
        nextStatus: deliveryStatus,
        providerMessageId
      });

      if (saved !== true) {
        return Object.freeze({
          success: false,
          status: "DELIVERY_STATE_UNCONFIRMED"
        });
      }
    } catch {
      return Object.freeze({
        success: false,
        status: "DELIVERY_STATE_UNCONFIRMED"
      });
    }

    // Even provider acceptance does not prove
    // delivery to the owner's Gmail inbox.
    return Object.freeze({
      success: deliveryStatus === "PROVIDER_ACCEPTED",
      status: deliveryStatus
    });
  }

  return Object.freeze({ deliver });
}

module.exports = Object.freeze({
  createOwnerWelcomeDeliveryOrchestrator
});