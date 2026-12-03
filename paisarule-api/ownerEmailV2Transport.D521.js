"use strict";

const KEY_PATTERN =
  /^paisarule\/owner-email\/v2\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GMAIL =
  /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/;

function uncertain() {

  return Object.freeze({
    accepted:false,
    uncertain:true,
    status:"DELIVERY_UNCERTAIN"
  });
}

function createEmailV2Transport({
  apiKey,
  createBaseTransport,
  fetchImpl
}={}) {

  if(
    typeof apiKey!=="string" ||
    !/^re_[^\s]{16,}$/.test(apiKey) ||
    typeof createBaseTransport!=="function" ||
    typeof fetchImpl!=="function"
  ) {

    throw Error(
      "V2_TRANSPORT_DEPENDENCIES_REQUIRED"
    );
  }

  async function sendMail(message) {

    if(
      !message ||
      typeof message.idempotencyKey!=="string" ||
      !KEY_PATTERN.test(message.idempotencyKey) ||
      typeof message.to!=="string" ||
      message.to.length>254 ||
      !GMAIL.test(message.to)
    ) {

      return Object.freeze({
        accepted:false,
        uncertain:false,
        status:"INVALID_MESSAGE"
      });
    }

    const {
      idempotencyKey,
      ...mail
    }=message;

    let calls=0;
    let conflict=false;
    let providerAttempted=false;

    try {

      const base=createBaseTransport({

        apiKey,

        fetchImpl:async(url,options)=>{

          if(
            url!=="https://api.resend.com/emails" ||
            !options ||
            options.method!=="POST"
          ) {

            throw Error(
              "UNEXPECTED_PROVIDER_ENDPOINT"
            );
          }

          calls++;

          if(calls!==1) {

            throw Error(
              "DUPLICATE_TRANSPORT_CALL"
            );
          }

          const body=JSON.parse(options.body);

          if(
            !Array.isArray(body.to) ||
            body.to.length!==1 ||
            body.to[0]!==mail.to
          ) {

            throw Error(
              "PROVIDER_RECIPIENT_MISMATCH"
            );
          }

          const headers=new Headers(
            options.headers
          );

          headers.set(
            "Idempotency-Key",
            idempotencyKey
          );

          providerAttempted=true;

          const response=await fetchImpl(
            url,{
              ...options,
              redirect:"error",
              headers
            }
          );

          if(
            response &&
            response.status===409
          ) {

            conflict=true;
          }

          return response;
        }
      });

      const result=await base.sendMail(mail);

      if(conflict) {

        return uncertain();
      }

      if(
        result &&
        result.accepted===true &&
        result.status==="PROVIDER_ACCEPTED" &&
        calls===1 &&
        providerAttempted &&
        typeof result.messageId==="string" &&
        UUID.test(result.messageId)
      ) {

        return Object.freeze({
          accepted:true,
          uncertain:false,
          status:"PROVIDER_ACCEPTED",
          messageId:result.messageId
        });
      }

      if(
        result &&
        result.accepted===false &&
        result.uncertain!==true &&
        (
          (
            !providerAttempted &&
            [
              "INVALID_MESSAGE",
              "INVALID_BRAND_ATTACHMENT"
            ].includes(result.status)
          ) ||
          (
            providerAttempted &&
            result.status==="PROVIDER_REJECTED"
          )
        )
      ) {

        return Object.freeze({
          accepted:false,
          uncertain:false,
          status:result.status
        });
      }

      return uncertain();

    } catch {

      // An unknown outcome must never enable
      // a second send under a different key.

      return uncertain();
    }
  }

  return Object.freeze({sendMail});
}

module.exports=Object.freeze({
  createEmailV2Transport
});