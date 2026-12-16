import existing from "./worker.production.mjs";

import {
  createAccountGateway,
  isAccountPath
} from "./account/nativeAccountGateway.mjs";

// PAISARULE R186:
// Recovery release is independent of registration.
// Existing native owner authentication remains delegated
// to the original Worker without modification.

const HOST="https://native-api.paisarule.com";

const RECOVERY_PATHS=new Set([

  "/native/v1/owner/auth/recovery/request",

  "/native/v1/owner/auth/recovery/verify",

  "/native/v1/owner/auth/recovery/reset"
]);

const account=createAccountGateway();

function deny(code,status){

  return new Response(

    JSON.stringify({
      success:false,
      status
    }),

    {
      status:code,

      headers:{

        "Content-Type":
          "application/json; charset=utf-8",

        "Cache-Control":"no-store",

        "X-Content-Type-Options":"nosniff",

        "Referrer-Policy":"no-referrer"
      }
    }
  );
}

export default Object.freeze({

  async fetch(request,env={},ctx){

    try{

      const url=new URL(request.url);

      if(isAccountPath(url.pathname)){

        if(

          url.origin!==HOST ||
          url.username ||
          url.password ||
          url.hash

        ){

          return deny(
            404,"ROUTE_NOT_FOUND"
          );
        }

        // Registration must remain locked even when
        // either release flag has been enabled.

        if(!RECOVERY_PATHS.has(url.pathname)){

          return deny(
            503,"REGISTRATION_RELEASE_PENDING"
          );
        }

        if(

          env.PAISARULE_NATIVE_ENABLED!=="1" ||

          env.PAISARULE_NATIVE_RECOVERY_RELEASE_APPROVED
            !=="1"

        ){

          return deny(
            503,"RECOVERY_RELEASE_PENDING"
          );
        }

        // Scope the legacy internal account flag
        // to this already-approved recovery request.
        // Never modify the original Worker environment.

        const recoveryEnv={

          ...env,

          PAISARULE_NATIVE_ACCOUNT_RELEASE_APPROVED:"1"
        };

        return await account.handle(
          request,recoveryEnv
        );
      }

      // Explicitly deny the future automatic route
      // on the Native host until its own release.

      if(

        url.origin===HOST &&

        url.pathname===
          "/native/v1/registration/automatic/submit"

      ){

        return deny(
          503,"REGISTRATION_RELEASE_PENDING"
        );
      }

      return await existing.fetch(
        request,env,ctx
      );

    }catch{

      return deny(
        503,"NATIVE_GATEWAY_UNAVAILABLE"
      );
    }
  }
});