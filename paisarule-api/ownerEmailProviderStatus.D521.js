"use strict";

const UUID=
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GMAIL=
  /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/;

const validId=v=>
  typeof v==="string" &&
  UUID.test(v);

const fail=status=>
  Object.freeze({
    success:false,
    status
  });

function classifyProviderEvent(event){

  switch(event){

    case "sent":
    case "queued":
    case "scheduled":

      return {
        status:"PROVIDER_ACCEPTED",
        retryAllowed:false,
        terminalEvidence:false
      };

    case "delivered":

      return {
        status:"DELIVERED",
        retryAllowed:false,
        terminalEvidence:true
      };

    case "delivery_delayed":

      return {
        status:"DELIVERY_DELAYED",
        retryAllowed:false,
        terminalEvidence:false
      };

    case "bounced":

      return {
        status:"BOUNCED",
        retryAllowed:false,
        terminalEvidence:true
      };

    case "suppressed":

      return {
        status:"SUPPRESSED",
        retryAllowed:false,
        terminalEvidence:true
      };

    case "failed":

      return {
        status:"PROVIDER_FAILED",
        retryAllowed:false,
        terminalEvidence:true
      };

    case "complained":

      return {
        status:"COMPLAINT_REVIEW_REQUIRED",
        retryAllowed:false,
        terminalEvidence:true
      };

    case "opened":
    case "clicked":

      // Engagement is not an exact
      // delivery-event timestamp.

      return {
        status:"ENGAGEMENT_OBSERVED",
        retryAllowed:false,
        terminalEvidence:false
      };

    default:

      return {
        status:"UNKNOWN_PROVIDER_EVENT",
        retryAllowed:false,
        terminalEvidence:false
      };
  }
}

function createProviderStatusAdapter({
  apiKey,
  fetchImpl
}={}){

  if(
    typeof apiKey!=="string" ||
    !/^re_[^\s]{16,}$/.test(apiKey) ||
    typeof fetchImpl!=="function"
  ){

    throw Error(
      "PROVIDER_STATUS_DEPENDENCIES_REQUIRED"
    );
  }

  async function retrieve(input={}){

    if(
      !input ||
      input.authorized!==true
    ){

      return fail("UNAUTHORIZED");
    }

    const allowed=new Set([
      "authorized",
      "deliveryId",
      "providerMessageId",
      "recipientEmail"
    ]);

    if(
      Object.keys(input).some(
        key=>!allowed.has(key)
      )
    ){

      return fail(
        "UNEXPECTED_STATUS_REQUEST_FIELD"
      );
    }

    const {
      deliveryId,
      providerMessageId,
      recipientEmail
    }=input;

    // These values MUST be loaded from a
    // trusted server-side delivery record.
    // Never pass browser-provided values.

    if(
      !validId(deliveryId) ||
      !validId(providerMessageId) ||
      typeof recipientEmail!=="string" ||
      recipientEmail.length>254 ||
      !GMAIL.test(recipientEmail)
    ){

      return fail(
        "PROVIDER_LOOKUP_IDENTITY_REQUIRED"
      );
    }

    const providerId=
      providerMessageId.toLowerCase();

    const endpoint=
      "https://api.resend.com/emails/"+
      providerId;

    try{

      const response=await fetchImpl(
        endpoint,{
          method:"GET",
          redirect:"error",
          headers:{
            Authorization:"Bearer "+apiKey,
            Accept:"application/json"
          },
          signal:AbortSignal.timeout(10000)
        }
      );

      if(!response){

        return fail(
          "PROVIDER_LOOKUP_UNCONFIRMED"
        );
      }

      if(response.status===404){

        // Missing provider record is NOT proof
        // that a previous email never sent.

        return fail(
          "PROVIDER_RECORD_NOT_FOUND"
        );
      }

      if(
        response.status===401 ||
        response.status===403
      ){

        return fail(
          "PROVIDER_READ_ACCESS_DENIED"
        );
      }

      if(response.status===429){

        return fail(
          "PROVIDER_RATE_LIMITED"
        );
      }

      if(response.status!==200){

        return fail(
          "PROVIDER_LOOKUP_UNCONFIRMED"
        );
      }

      const record=await response.json();

      if(
        !record ||
        record.object!=="email" ||
        !validId(record.id) ||
        record.id.toLowerCase()!==providerId
      ){

        return fail(
          "PROVIDER_RECORD_ID_MISMATCH"
        );
      }

      if(
        !Array.isArray(record.to) ||
        record.to.length!==1 ||
        record.to[0]!==recipientEmail
      ){

        return fail(
          "PROVIDER_RECIPIENT_MISMATCH"
        );
      }

      if(
        typeof record.created_at!=="string" ||
        !Number.isFinite(
          Date.parse(record.created_at)
        ) ||
        typeof record.last_event!=="string"
      ){

        return fail(
          "PROVIDER_EVIDENCE_INVALID"
        );
      }

      const outcome=classifyProviderEvent(
        record.last_event
      );

      if(
        outcome.status===
          "UNKNOWN_PROVIDER_EVENT"
      ){

        return fail(
          "UNKNOWN_PROVIDER_EVENT"
        );
      }

      // The provider created_at timestamp is
      // NOT a delivery-event timestamp.
      //
      // No HTML, email body, OTP, setup link,
      // attachment or API key is returned.

      return Object.freeze({

        success:true,

        deliveryId:deliveryId.toLowerCase(),

        providerMessageId:providerId,

        providerCreatedAt:
          new Date(
            record.created_at
          ).toISOString(),

        providerEvent:record.last_event,

        status:outcome.status,

        retryAllowed:false,

        terminalEvidence:
          outcome.terminalEvidence
      });

    } catch {

      return fail(
        "PROVIDER_LOOKUP_UNCONFIRMED"
      );
    }
  }

  return Object.freeze({retrieve});
}

module.exports=Object.freeze({
  createProviderStatusAdapter,
  classifyProviderEvent
});