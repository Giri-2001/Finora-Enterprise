"use strict";

/*
 * PAISARULE D509
 * Trusted internal handoff. NOT production wired.
 *
 * No public endpoint, no database pool, no scheduler.
 * All sensitive actions are injected by trusted callers.
 *
 * LIMITATION:
 * A crash between committed token rotation and
 * delivery acknowledgement can still lose the URL.
 * A durable encrypted outbox is needed before launch.
 */

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MESSAGE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function status(value) {
  return Object.freeze({
    success: false,
    status: value
  });
}

function createOwnerWelcomeRecoveryHandoff({
  recoverInvitation,
  loadApprovedProfile,
  buildWelcomeEmail,
  claimDelivery,
  sendMail,
  finalizeDelivery
} = {}) {
  const dependencies = [
    recoverInvitation,
    loadApprovedProfile,
    buildWelcomeEmail,
    claimDelivery,
    sendMail,
    finalizeDelivery
  ];

  if (dependencies.some(fn => typeof fn !== "function")) {
    throw new Error("TRUSTED_HANDOFF_DEPENDENCIES_REQUIRED");
  }

  async function deliverRecoveredWelcome({
    authorized,
    operatorConfirmed,
    registrationIntentId,
    expectedTokenHash
  } = {}) {
    if (
      authorized !== true ||
      operatorConfirmed !== true
    ) {
      return status("RECOVERY_NOT_AUTHORIZED");
    }

    if (
      typeof registrationIntentId !== "string" ||
      !UUID.test(registrationIntentId)
    ) {
      return status("INVALID_REGISTRATION_ID");
    }

    /*
     * The recovery repository is authoritative for
     * token validation, authorization and DB isolation.
     */
    let invitation;

    try {
      invitation = await recoverInvitation({
        authorized: true,
        operatorConfirmed: true,
        registrationIntentId,
        expectedTokenHash
      });
    } catch {
      return status("RECOVERY_OUTCOME_UNCONFIRMED");
    }

    if (
      !invitation ||
      invitation.success !== true ||
      invitation.status !== "INVITATION_REISSUED" ||
      invitation.registrationIntentId !==
        registrationIntentId ||
      invitation.deliveryStatus !== "NOT_SENT" ||
      typeof invitation.setupUrl !== "string" ||
      !invitation.setupUrl.startsWith("https://")
    ) {
      return status("INVITATION_NOT_REISSUED");
    }

    /*
     * From this point, the newly issued raw setup
     * URL exists only in this process's memory.
     */
    let message;

    try {
      const profile = await loadApprovedProfile({
        registrationIntentId
      });

      if (
        !profile ||
        profile.approvalStatus !== "APPROVED" ||
        typeof profile.email !== "string" ||
        !/^[^@\s]+@gmail\.com$/i.test(profile.email)
      ) {
        return status("PROFILE_UNCONFIRMED_RECOVERY_REQUIRED");
      }

      message = await buildWelcomeEmail({
        approvalStatus: "APPROVED",
        businessName: profile.businessName,
        branchName: profile.branchName,
        username: profile.username,
        setupUrl: invitation.setupUrl
      });

      if (!message || typeof message !== "object") {
        return status("EMAIL_BUILD_RECOVERY_REQUIRED");
      }

      // Never allow builder data to override recipient.
      message = {
        ...message,
        to: profile.email
      };
    } catch {
      return status("EMAIL_BUILD_RECOVERY_REQUIRED");
    }

    let claimed = false;

    try {
      claimed = await claimDelivery({
        registrationIntentId,
        expectedStatus: "NOT_SENT",
        nextStatus: "SENDING"
      });
    } catch {
      claimed = false;
    }

    if (claimed !== true) {
      return status("DELIVERY_CLAIM_UNCONFIRMED");
    }

    let receipt;

    try {
      receipt = await sendMail(message);
    } catch {
      receipt = {
        accepted: false,
        uncertain: true
      };
    }

    let nextStatus = "DELIVERY_FAILED";
    let providerMessageId = null;

    if (
      receipt &&
      receipt.accepted === true &&
      typeof receipt.messageId === "string" &&
      MESSAGE_ID.test(receipt.messageId)
    ) {
      nextStatus = "PROVIDER_ACCEPTED";
      providerMessageId = receipt.messageId;
    } else if (
      !receipt ||
      receipt.uncertain === true ||
      receipt.accepted === true
    ) {
      nextStatus = "DELIVERY_UNCERTAIN";
    }

    let finalized = false;

    try {
      finalized = await finalizeDelivery({
        registrationIntentId,
        expectedStatus: "SENDING",
        nextStatus,
        providerMessageId
      });
    } catch {
      finalized = false;
    }

    if (finalized !== true) {
      return status("DELIVERY_STATE_UNCONFIRMED");
    }

    /*
     * Provider acceptance is not proof of inbox delivery.
     * Never return raw setup URL or plaintext token.
     */
    return Object.freeze({
      success: nextStatus === "PROVIDER_ACCEPTED",
      status: nextStatus
    });
  }

  return Object.freeze({
    deliverRecoveredWelcome
  });
}

module.exports = Object.freeze({
  createOwnerWelcomeRecoveryHandoff
});