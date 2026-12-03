"use strict";

const {
  createBrandedOwnerEmail
} = require("./registrationBrandedOwnerEmail.R15");

const {
  decryptWelcomePayload
} = require("./ownerWelcomeOutboxCrypto");

const {
  hashOwnerSetupToken
} = require("./registrationOwnerSetupToken");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GMAIL =
  /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/i;

function expiryMilliseconds(value) {

  const milliseconds =
    value instanceof Date
      ? value.getTime()
      : typeof value === "string"
        ? Date.parse(value)
        : NaN;

  if (!Number.isFinite(milliseconds)) {
    throw Error("INVITATION_EXPIRY_INVALID");
  }

  return milliseconds;
}

function createOwnerEmailDeliveryWorker({
  welcome,
  rejection,
  loadClaimedProfile,
  transport,
  encryptionKey,
  keyId
} = {}) {

  for (const queue of [welcome,rejection]) {

    if (
      !queue ||
      typeof queue.claim !== "function" ||
      typeof queue.finalize !== "function"
    ) {
      throw Error("DELIVERY_QUEUE_REQUIRED");
    }
  }

  if (
    typeof loadClaimedProfile !== "function" ||
    !transport ||
    typeof transport.sendMail !== "function" ||
    !Buffer.isBuffer(encryptionKey) ||
    encryptionKey.length !== 32 ||
    typeof keyId !== "string" ||
    !/^[A-Za-z0-9_-]{1,32}$/.test(keyId)
  ) {
    throw Error("DELIVERY_DEPENDENCIES_REQUIRED");
  }

  async function deliver({
    authorized,
    registrationIntentId,
    decision
  } = {}) {

    if (
      authorized !== true ||
      typeof registrationIntentId !== "string" ||
      !UUID.test(registrationIntentId) ||
      !["APPROVED","REJECTED"].includes(decision)
    ) {
      return {
        success: false,
        status: "INVALID_DELIVERY_REQUEST"
      };
    }

    const id = registrationIntentId.toLowerCase();

    const queue =
      decision === "APPROVED"
        ? welcome
        : rejection;

    let claim;

    try {

      claim = await queue.claim({
        authorized: true,
        registrationIntentId: id
      });

    } catch {

      return {
        success: false,
        status: "CLAIM_UNCONFIRMED"
      };
    }

    if (
      !claim ||
      claim.success !== true ||
      claim.status !== "CLAIMED" ||
      claim.registrationIntentId !== id ||
      typeof claim.claimId !== "string" ||
      !UUID.test(claim.claimId)
    ) {
      return {
        success: false,
        status: "OUTBOX_NOT_CLAIMABLE"
      };
    }

    let nextStatus = "DELIVERY_FAILED";
    let providerMessageId = null;

    try {

      // Must be loaded by a trusted DB adapter.
      // Never accept recipient or profile from UI.

      const profile = await loadClaimedProfile({
        registrationIntentId: id,
        claimId: claim.claimId,
        decision
      });

      if (
        !profile ||
        profile.registrationIntentId !== id ||
        profile.approvalStatus !== decision ||
        typeof profile.email !== "string" ||
        profile.email.length > 254 ||
        !GMAIL.test(profile.email)
      ) {
        throw Error("CLAIMED_PROFILE_INVALID");
      }

      const input = {
        decision,
        ownerName: profile.ownerName,
        businessName: profile.businessName,
        branchName: profile.branchName,
        username: profile.username
      };

      if (decision === "APPROVED") {

        const payload = decryptWelcomePayload({
          key: encryptionKey,
          registrationIntentId: id,
          envelope: claim.encryptedPayload,
          expectedKeyId: keyId
        });

        if (
          payload.recipientEmail !== profile.email
        ) {
          throw Error("RECIPIENT_MISMATCH");
        }

        const url = new URL(payload.setupUrl);

        const token =
          url.searchParams.get("token");

        if (
          hashOwnerSetupToken(token) !==
            profile.tokenHash ||
          expiryMilliseconds(payload.expiresAt) !==
            expiryMilliseconds(profile.expiresAt)
        ) {
          throw Error("INVITATION_MISMATCH");
        }

        input.setupUrl = payload.setupUrl;

      } else {

        input.declineReason =
          profile.declineReason;
      }

      const mail = createBrandedOwnerEmail(input);

      // Refresh trusted database state after
      // composition and immediately before transport.

      const freshProfile=await loadClaimedProfile({
        registrationIntentId:id,
        claimId:claim.claimId,
        decision
      });

      if(
        !freshProfile ||
        freshProfile.registrationIntentId!==id ||
        freshProfile.approvalStatus!==decision
      ){
        throw Error("FINAL_RECIPIENT_CHECK_FAILED");
      }

      const stableFields=[
        "email",
        "ownerName",
        "businessName",
        "branchName",
        "username",
        "declineReason"
      ];

      for(const field of stableFields){
        if(freshProfile[field]!==profile[field]){
          throw Error("FINAL_PROFILE_CHANGED");
        }
      }

      if(decision==="APPROVED"){

        if(
          freshProfile.tokenHash!==profile.tokenHash ||
          expiryMilliseconds(freshProfile.expiresAt)!==
            expiryMilliseconds(profile.expiresAt) ||
          expiryMilliseconds(freshProfile.expiresAt)<=Date.now()
        ){
          throw Error("FINAL_INVITATION_CHECK_FAILED");
        }
      }

      // Any exception after transport invocation
      // may mean the provider already accepted mail.

      nextStatus = "DELIVERY_UNCERTAIN";

      const receipt = await transport.sendMail({
        ...mail,
        to: profile.email,
        idempotencyKey:
          "paisarule/owner-review/v1/" +
          decision.toLowerCase() + "/" + id
      });

      if (
        receipt &&
        receipt.accepted === true &&
        receipt.status === "PROVIDER_ACCEPTED" &&
        typeof receipt.messageId === "string" &&
        UUID.test(receipt.messageId)
      ) {

        nextStatus = "PROVIDER_ACCEPTED";
        providerMessageId = receipt.messageId;

      } else if (
        receipt &&
        receipt.accepted === false &&
        receipt.uncertain !== true &&
        [
          "PROVIDER_REJECTED",
          "INVALID_MESSAGE",
          "INVALID_BRAND_ATTACHMENT"
        ].includes(receipt.status)
      ) {

        nextStatus = "DELIVERY_FAILED";
      }

    } catch {
      // Do not disclose mail content, tokens,
      // database parameters or provider secrets.
    }

    try {

      const final = await queue.finalize({
        authorized: true,
        registrationIntentId: id,
        claimId: claim.claimId,
        nextStatus,
        providerMessageId
      });

      if (
        !final ||
        final.success !== true ||
        final.status !== nextStatus
      ) {
        return {
          success: false,
          status: "FINALIZATION_UNCONFIRMED"
        };
      }

    } catch {

      return {
        success: false,
        status: "FINALIZATION_UNCONFIRMED"
      };
    }

    return {
      success: nextStatus === "PROVIDER_ACCEPTED",
      status: nextStatus
    };
  }

  // No timer, automatic startup or automatic resend.

  return Object.freeze({ deliver });
}

module.exports = Object.freeze({
  createOwnerEmailDeliveryWorker
});