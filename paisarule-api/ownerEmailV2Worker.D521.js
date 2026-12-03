"use strict";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ACTOR=/^[A-Za-z0-9._:@-]{3,100}$/;

const {
  isDeepStrictEqual
}=require("node:util");

const PROVIDER_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DEFINITE_FAILURES=new Set([
  "PROVIDER_REJECTED",
  "INVALID_MESSAGE",
  "INVALID_BRAND_ATTACHMENT"
]);

const validId=v=>
  typeof v==="string" && UUID.test(v);

const fail=status=>
  Object.freeze({success:false,status});

function createEmailV2Worker({
  claimManual,
  loadClaimedContext,
  prepareMessage,
  transport,
  finalizeAtomic
}={}) {

  if(
    typeof claimManual!=="function" ||
    typeof loadClaimedContext!=="function" ||
    typeof prepareMessage!=="function" ||
    !transport ||
    typeof transport.sendMail!=="function" ||
    typeof finalizeAtomic!=="function"
  ) {

    throw Error(
      "V2_WORKER_DEPENDENCIES_REQUIRED"
    );
  }

  async function deliver({
    authorized,
    deliveryId,
    workerId
  }={}) {

    if(authorized!==true) {

      return fail("UNAUTHORIZED");
    }

    if(
      !validId(deliveryId) ||
      typeof workerId!=="string" ||
      !ACTOR.test(workerId)
    ) {

      return fail("INVALID_WORKER_REQUEST");
    }

    deliveryId=deliveryId.toLowerCase();

    let claim;

    try {

      // Dedicated manual claim adapter MUST
      // restrict the SQL to RETRY and RESEND.

      claim=await claimManual({
        authorized:true,
        deliveryId,
        workerId
      });

    } catch {

      return fail(
        "CLAIM_OUTCOME_UNCONFIRMED"
      );
    }

    if(!claim || claim.success!==true) {

      return fail(
        "DELIVERY_NOT_CLAIMABLE"
      );
    }

    if(
      claim.status!=="CLAIMED" ||
      claim.deliveryId!==deliveryId ||
      !validId(claim.claimId) ||
      !validId(claim.registrationIntentId) ||
      !["RETRY","RESEND"].includes(
        claim.deliveryKind
      ) ||
      claim.providerIdempotencyKey!==
        "paisarule/owner-email/v2/"+deliveryId
    ) {

      // Do not send or finalize an invalid claim.

      return fail(
        "CLAIM_RECONCILIATION_REQUIRED"
      );
    }

    let nextStatus;
    let providerMessageId=null;
    let failureCode=null;
    let transportStarted=false;

    try {

      const context=await loadClaimedContext(
        claim
      );

      if(!context) {

        throw Error(
          "CLAIMED_CONTEXT_UNAVAILABLE"
        );
      }

      const message=await prepareMessage({
        ...context,
        claim
      });

      if(
        !message ||
        !context.profile ||
        context.profile.verified!==true ||
        message.to!==context.profile.email ||
        message.idempotencyKey!==
          claim.providerIdempotencyKey
      ) {

        throw Error(
          "PREPARED_MESSAGE_INVALID"
        );
      }

      // Re-open the trusted claimed context.
      // This rechecks verified Gmail, active claim,
      // invitation state and provider safety evidence.

      const freshContext=await loadClaimedContext(
        claim
      );

      if(
        !freshContext ||
        !freshContext.profile ||
        freshContext.profile.verified!==true ||
        freshContext.profile.email!==message.to
      ){
        throw Error("FINAL_CLAIMED_CONTEXT_UNAVAILABLE");
      }

      for(const field of [
        "profile",
        "delivery",
        "payload",
        "invitation",
        "activated"
      ]){

        if(!isDeepStrictEqual(
          context[field],
          freshContext[field]
        )){
          throw Error("FINAL_CLAIMED_CONTEXT_CHANGED");
        }
      }

      if(claim.templateKind==="OWNER_SETUP"){

        const expiresAt=
          new Date(
            freshContext.invitation?.expiresAt
          ).getTime();

        const databaseNow=
          new Date(
            freshContext.databaseNow
          ).getTime();

        if(
          !Number.isFinite(expiresAt) ||
          !Number.isFinite(databaseNow) ||
          expiresAt<=databaseNow ||
          freshContext.invitation.consumedAt!==null ||
          freshContext.invitation.revokedAt!==null ||
          freshContext.activated!==false
        ){
          throw Error("FINAL_SETUP_INVITATION_INVALID");
        }
      }

      transportStarted=true;

      // Exactly one provider invocation.
      // No retry loop.

      const outcome=await transport.sendMail(
        message
      );

      if(
        outcome &&
        outcome.accepted===true &&
        outcome.uncertain!==true &&
        outcome.status==="PROVIDER_ACCEPTED" &&
        typeof outcome.messageId==="string" &&
        PROVIDER_UUID.test(outcome.messageId)
      ) {

        nextStatus="PROVIDER_ACCEPTED";

        providerMessageId=outcome.messageId;

      } else if(
        outcome &&
        outcome.accepted===false &&
        outcome.uncertain===false &&
        DEFINITE_FAILURES.has(outcome.status)
      ) {

        nextStatus="DELIVERY_FAILED";

        failureCode=outcome.status;

      } else {

        nextStatus="DELIVERY_UNCERTAIN";

        failureCode="PROVIDER_OUTCOME_UNCONFIRMED";
      }

    } catch {

      if(transportStarted) {

        nextStatus="DELIVERY_UNCERTAIN";

        failureCode="PROVIDER_OUTCOME_UNCONFIRMED";

      } else {

        nextStatus="DELIVERY_FAILED";

        failureCode="PRETRANSPORT_VALIDATION_FAILED";
      }
    }

    try {

      const result=await finalizeAtomic({
        authorized:true,
        deliveryId,
        registrationIntentId:
          claim.registrationIntentId,
        claimId:claim.claimId,
        workerId,
        nextStatus,
        providerMessageId,
        failureCode
      });

      if(
        !result ||
        result.success!==true ||
        result.deliveryId!==deliveryId ||
        result.status!==nextStatus
      ) {

        return fail(
          "FINALIZATION_RECONCILIATION_REQUIRED"
        );
      }

      return Object.freeze({
        success:true,
        deliveryId,
        status:nextStatus,
        sentAt:result.sentAt || null,
        failedAt:result.failedAt || null
      });

    } catch {

      return fail(
        "FINALIZATION_RECONCILIATION_REQUIRED"
      );
    }
  }

  return Object.freeze({deliver});
}

module.exports=Object.freeze({
  createEmailV2Worker
});