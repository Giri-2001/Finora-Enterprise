"use strict";

const {
  performance
} = require("node:perf_hooks");

const {
  createNativeAccountProjection
} = require("./nativeAccountProjection.cjs");

const {
  prepareRequest,

  isProductionRecoveryTransport
} = require("./nativeAccountHttps.cjs");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function result(code,data) {

  return Object.freeze({

    code,

    data:Object.freeze(data)
  });
}

function fail(code,status) {

  return result(code,{

    success:false,

    status
  });
}

function validId(value) {

  return typeof value==="string" &&
    UUID.test(value);
}

function createNativeAccountFlow({

  transport,

  testOnly=false,

  production=false,

  recoveryReleaseApproved=false,

  recoveryGrantLifetimeMs

}={}) {

  // This integration remains isolated from production
  // until the actual server expiry contract is validated.

  if (production && testOnly) {

    throw Error("CONFLICTING_ACCOUNT_MODES");
  }

  if (production) {

    if (

      recoveryReleaseApproved !== true ||

      !isProductionRecoveryTransport(transport)

    ) {

      throw Error("ACCOUNT_FLOW_RELEASE_PENDING");
    }

  } else if (testOnly!==true) {

    throw Error("ACCOUNT_FLOW_RELEASE_PENDING");
  }

  if (typeof transport?.execute!=="function") {

    throw Error("ACCOUNT_TRANSPORT_REQUIRED");
  }

  if (

    !Number.isSafeInteger(recoveryGrantLifetimeMs) ||

    recoveryGrantLifetimeMs<=0 ||

    recoveryGrantLifetimeMs>300000

  ) {

    throw Error("RECOVERY_GRANT_LIFETIME_REQUIRED");
  }

  const projection=
    createNativeAccountProjection();

  let generation=0;

  let challenge=null;

  let busy=false;

  function clear() {

    generation++;

    challenge=null;

    projection.clear();
  }

  async function execute(operation,input,bearer) {

    if (

      production &&

      ![

        "RECOVERY_REQUEST",

        "RECOVERY_VERIFY",

        "RECOVERY_RESET"

      ].includes(operation)

    ) {

      return fail(

        503,"REGISTRATION_RELEASE_PENDING"
      );
    }

    if (busy) {

      return fail(
        409,"REQUEST_IN_PROGRESS"
      );
    }

    if (operation==="REGISTRATION_SUBMIT") {

      return fail(
        503,"AUTOMATIC_REGISTRATION_RELEASE_PENDING"
      );
    }

    busy=true;

    const initialGeneration=generation;

    const started=performance.now();

    let resetStarted=false;
    let resetRetryAllowed=false;

    try {

      let payload=input;

      let privateBearer=bearer;

      switch(operation) {

        case "RECOVERY_REQUEST":

        case "REGISTRATION_INTENT":

          challenge=null;

          projection.clear();

          break;

        case "RECOVERY_VERIFY":

          if (

            !challenge ||

            challenge.generation!==generation ||

            challenge.username!==input?.username ||

            challenge.email!==input?.email ||

            challenge.id!==input?.challengeId

          ) {

            return fail(
              403,"RECOVERY_CONTEXT_REQUIRED"
            );
          }

          break;

        case "RECOVERY_RESET":

          // Validate the complete public payload
          // before consuming the private grant.

          prepareRequest(operation,input);

          payload=projection.recoveryResetRequest(

            input,

            generation,

            true
          );

          challenge=null;

          resetStarted=true;

          break;

        case "REGISTRATION_SEND":

        case "REGISTRATION_VERIFY": {

          const prepared=
            projection.registrationRequest(

              operation,

              input,

              bearer,

              generation
            );

          payload=prepared.input;

          privateBearer=prepared.bearer;

          break;
        }

        case "REGISTRATION_USERNAME":

          break;

        default:

          return fail(
            400,"ACCOUNT_OPERATION_DENIED"
          );
      }

      prepareRequest(

        operation,

        payload,

        privateBearer
      );

      const raw=await transport.execute(

        operation,

        payload,

        privateBearer
      );

      if (generation!==initialGeneration) {

        return fail(
          403,"ACCOUNT_CONTEXT_CHANGED"
        );
      }

      if (

        !raw ||

        !Number.isInteger(raw.code) ||

        !raw.data ||

        typeof raw.data!=="object" ||

        Array.isArray(raw.data)

      ) {

        return fail(
          503,"ACCOUNT_RESPONSE_INVALID"
        );
      }

      const data=raw.data;

      if (raw.code===429) {

        if (operation==="REGISTRATION_SEND") {

          projection.clear();
        }

        return fail(
          429,"RATE_LIMITED"
        );
      }

      switch(operation) {

        case "RECOVERY_REQUEST":

          if (

            ![200,202].includes(raw.code) ||

            data.status!=="ACCEPTED" ||

            !validId(data.challengeId)

          ) {

            return fail(
              503,"RECOVERY_REQUEST_NOT_CONFIRMED"
            );
          }

          challenge={

            generation,

            username:input.username,

            email:input.email,

            id:data.challengeId
          };

          return result(raw.code,{

            status:"ACCEPTED",

            challengeId:data.challengeId,

            resendAfterSeconds:60
          });

        case "RECOVERY_VERIFY": {

          // Preserve the existing server's HTTP 200
          // domain failure without exposing credentials.

          if (

            raw.code===200 &&

            data.status==="INVALID"

          ) {

            return result(200,{

              status:"INVALID"
            });
          }

          if (

            raw.code!==200 ||

            data.status!=="VERIFIED"

          ) {

            return fail(
              400,"OTP_NOT_VERIFIED"
            );
          }

          const remaining=

            recoveryGrantLifetimeMs -

            Math.ceil(performance.now()-started);

          if (remaining<=0) {

            return fail(
              503,"RECOVERY_GRANT_EXPIRED"
            );
          }

          return projection.projectRecoveryGrant(

            raw,

            input,

            generation,

            remaining
          );
        }

        case "RECOVERY_RESET":

          if (

            raw.code===200 &&

            data.status==="RESET"

          ) {

            projection.clear();

            return result(200,{

              status:"RESET",

              ...(typeof data.notificationAccepted==="boolean"

                ? {

                    notificationAccepted:
                      data.notificationAccepted

                  }

                : {})
            });
          }

          // R178: only definitive password-policy
          // rejections permit a manual retry.
          // INVALID and uncertain outcomes clear the grant.

          if (

            raw.code===200 &&

            [

              "INVALID",

              "INVALID_PASSWORD",

              "PASSWORD_REUSED"

            ].includes(data.status)

          ) {

            resetRetryAllowed=
              data.status==="PASSWORD_REUSED" ||
              data.status==="INVALID_PASSWORD";

            return result(200,{

              status:data.status
            });
          }

          return fail(
            503,"PASSWORD_RESET_NOT_CONFIRMED"
          );

        case "REGISTRATION_INTENT":

          return projection.projectRegistrationIntent(

            raw,

            input,

            generation,

            Math.ceil(performance.now()-started)
          );

        case "REGISTRATION_SEND":

          return projection.projectRegistrationSend(
            raw
          );

        case "REGISTRATION_VERIFY":

          return projection.projectRegistrationVerify(
            raw
          );

        case "REGISTRATION_USERNAME": {

          const username=input.trim().toLowerCase();

          if (

            raw.code!==200 ||

            data.success!==true ||

            data.verified!==true ||

            data.username!==username ||

            typeof data.available!=="boolean"

          ) {

            return fail(
              503,"USERNAME_LOOKUP_UNCONFIRMED"
            );
          }

          return result(200,{

            success:true,

            verified:true,

            username,

            available:data.available
          });
        }

        default:

          return fail(
            400,"ACCOUNT_OPERATION_DENIED"
          );
      }

    } catch {

      // Never expose exception text or private tokens.

      if (operation==="REGISTRATION_SEND") {

        projection.clear();
      }

      return fail(
        400,"ACCOUNT_OPERATION_NOT_CONFIRMED"
      );

    } finally {

      try {

        if (resetStarted) {

          projection.completeRecoveryReset(

            resetRetryAllowed &&
            generation===initialGeneration
          );
        }

      } finally {

        busy=false;
      }
    }
  }

  return Object.freeze({

    execute,

    clear
  });
}

module.exports=Object.freeze({

  createNativeAccountFlow
});