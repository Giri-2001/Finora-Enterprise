"use strict";

// PAISARULE FAST-TRACK R8
//
// Dependency-injected approval confirmation delivery.
// NO HTTP endpoint, database pool, provider key or auto-start.
//
// Required trusted integrations:
// 1. loadApprovedRegistration: authoritative DB read
// 2. claimConfirmation: atomic, persistent, one-time claim
// 3. sendMail: approved transport
// 4. finalizeConfirmation: persistent terminal status
//
// Never automatically retry uncertain deliveries.
// Invitation and password setup are separate workflows.

const {
  createApprovalConfirmationEmail
} = require("./registrationApprovalConfirmationEmail");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GMAIL =
  /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/i;

const MESSAGE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function result(status) {
  return Object.freeze({
    success: status === "PROVIDER_ACCEPTED",
    status
  });
}

function createApprovalConfirmationDelivery({
  enabled = false,
  loadApprovedRegistration,
  claimConfirmation,
  sendMail,
  finalizeConfirmation
} = {}) {
  for (const dependency of [
    loadApprovedRegistration,
    claimConfirmation,
    sendMail,
    finalizeConfirmation
  ]) {
    if (typeof dependency !== "function") {
      throw new Error("TRUSTED_DELIVERY_DEPENDENCY_REQUIRED");
    }
  }

  async function deliver({
    authorized = false,
    registrationIntentId
  } = {}) {
    if (enabled !== true) {
      return result("DELIVERY_DISABLED");
    }

    if (authorized !== true) {
      return result("ADMIN_AUTHORIZATION_REQUIRED");
    }

    if (
      typeof registrationIntentId !== "string" ||
      !UUID.test(registrationIntentId)
    ) {
      return result("INVALID_REGISTRATION_INTENT_ID");
    }

    let owner;

    try {
      owner = await loadApprovedRegistration({
        registrationIntentId
      });
    } catch {
      return result("APPROVAL_VERIFICATION_FAILED");
    }

    if (
      !owner ||
      owner.registrationIntentId !== registrationIntentId ||
      owner.approvalStatus !== "APPROVED" ||
      typeof owner.email !== "string" ||
      owner.email.length > 254 ||
      !GMAIL.test(owner.email)
    ) {
      return result("APPROVED_RECIPIENT_NOT_VERIFIED");
    }

    let message;

    try {
      message = createApprovalConfirmationEmail({
        approvalStatus: owner.approvalStatus,
        businessName: owner.businessName,
        ownerName: owner.ownerName
      });
    } catch {
      return result("INVALID_APPROVED_OWNER_PROFILE");
    }

    let claimed = false;

    try {
      claimed = await claimConfirmation({
        registrationIntentId,
        expectedStatus: "NOT_SENT",
        nextStatus: "SENDING"
      });
    } catch {
      claimed = false;
    }

    if (claimed !== true) {
      return result("DELIVERY_ALREADY_CLAIMED_OR_UNCONFIRMED");
    }

    let receipt;

    try {
      receipt = await sendMail({
        ...message,
        to: owner.email
      });
    } catch {
      receipt = {
        accepted: false,
        uncertain: true
      };
    }

    let status = "DELIVERY_FAILED";
    let providerMessageId = null;

    if (
      receipt &&
      receipt.accepted === true &&
      typeof receipt.messageId === "string" &&
      MESSAGE_ID.test(receipt.messageId)
    ) {
      status = "PROVIDER_ACCEPTED";
      providerMessageId = receipt.messageId;
    } else if (
      !receipt ||
      receipt.uncertain === true ||
      receipt.accepted === true
    ) {
      status = "DELIVERY_UNCERTAIN";
    }

    try {
      const finalized = await finalizeConfirmation({
        registrationIntentId,
        expectedStatus: "SENDING",
        nextStatus: status,
        providerMessageId
      });

      if (finalized !== true) {
        return result("DELIVERY_STATE_UNCONFIRMED");
      }
    } catch {
      return result("DELIVERY_STATE_UNCONFIRMED");
    }

    // Provider acceptance is not proof of inbox delivery.
    return result(status);
  }

  return Object.freeze({ deliver });
}

module.exports = Object.freeze({
  createApprovalConfirmationDelivery
});