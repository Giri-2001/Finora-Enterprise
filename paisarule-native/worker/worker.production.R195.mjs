import existing from "./worker.production.R158.mjs";

// R195: OTP request and verification release.
// Actual password reset requires separate approval.

const HOST="https://native-api.paisarule.com";

const RESET_PATH=
  "/native/v1/owner/auth/recovery/reset";

export default Object.freeze({

  async fetch(request,env={},ctx){

    const url=new URL(request.url);

    if(

      url.origin===HOST &&

      url.pathname===RESET_PATH

    ){

      return new Response(

        JSON.stringify({

          success:false,

          status:"PASSWORD_RESET_RELEASE_PENDING"
        }),

        {

          status:503,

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

    return existing.fetch(request,env,ctx);
  }
});