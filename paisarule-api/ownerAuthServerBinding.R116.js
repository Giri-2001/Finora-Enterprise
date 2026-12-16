"use strict";

const {
  createRemoteLogoutRuntime
}=require("./remote-logout/remoteLogoutRuntime.R114.js");

const {
  createRemoteLogoutResend
}=require("./remote-logout/remoteLogoutResend.R110.js");

const {
  ROUTES:REMOTE_ROUTES
}=require("./remote-logout/remoteLogoutGatewayCore.R104.js");


// PAISARULE D521-R35-A
// Production Owner Authentication server binding.
// Release disabled by default.

const {
  createOwnerAuthProductionRuntime
}=require("./ownerAuthProductionRuntime.R114.js");

const {
  assertDatabaseIdentity
}=require("./ownerProductionReviewRuntime.D521.js");

const {
  createOwnerCloudSessionValidation
}=require("./ownerCloudSessionValidation.D521.js");

const {
  createOwnerCloudSessionLifecycle
}=require("./ownerCloudSessionLifecycle.D521.js");

const PROJECT=
  "f8882895-93dd-41c1-abda-e3a72b66ec75";

const ENVIRONMENT=
  "f321e654-92cc-437a-9781-241e4a994b45";

const SERVICE=
  "02f67f89-0d21-42aa-a24f-c54495ba32b2";

const RECOVERY_ROUTES=Object.freeze([
  "/owner/auth/recovery/request",
  "/owner/auth/recovery/verify",
  "/owner/auth/recovery/reset"
]);

const ROUTES=Object.freeze([

  "/registration/owner/setup-password",

  "/owner/auth/login",

  ...RECOVERY_ROUTES

]);

function createOwnerAuthServerBinding({

  pool,

  env=process.env,

  connectRemoteListener

}={}) {

  const railway=Boolean(

    env.RAILWAY_PROJECT_ID ||

    env.RAILWAY_ENVIRONMENT_ID ||

    env.RAILWAY_SERVICE_ID
  );

  const correctIdentity=

    env.RAILWAY_PROJECT_ID===PROJECT &&

    env.RAILWAY_ENVIRONMENT_ID===ENVIRONMENT &&

    env.RAILWAY_SERVICE_ID===SERVICE;

  // PAISARULE_D521_TASK2_ACTIVATION_ONLY
  const loginRequested =
    env.PAISARULE_OWNER_AUTH_RELEASE_APPROVED==="1";

  const setupRequested =
    env.PAISARULE_OWNER_PASSWORD_SETUP_RELEASE_APPROVED==="1";

  const requested =
    loginRequested || setupRequested;

  const enabled=

    requested &&

    correctIdentity &&

    env.PAISARULE_OWNER_HANDOVER_RELEASE_APPROVED==="1" &&

    env.PAISARULE_CLOUD_ADMIN_REVIEW_RELEASE_APPROVED==="1";

  if (requested && !enabled) {

    throw Error(
      "OWNER_AUTH_RELEASE_GATE_DENIED"
    );
  }

  const recoveryRequested =
    env.PAISARULE_OWNER_RECOVERY_RELEASE_APPROVED==="1";

  const recoveryEnabled =
    enabled && loginRequested && recoveryRequested;

  if (recoveryRequested && !recoveryEnabled) {

    throw Error("OWNER_RECOVERY_RELEASE_GATE_DENIED");

  }


  const remoteRequested =
    env.PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED==="1";

  const remoteEnabled =
    remoteRequested &&
    enabled &&
    loginRequested &&
    correctIdentity;

  if(remoteRequested && !remoteEnabled){

    throw Error("REMOTE_LOGOUT_RELEASE_GATE_DENIED");
  }

  async function remoteDatabaseGuard(client){

    const result=await assertDatabaseIdentity(client);

    if(result!==undefined && result!==true){

      throw Error("PRODUCTION_DATABASE_IDENTITY_DENIED");
    }
  }

  const remoteLogoutRuntime=remoteEnabled

    ? createRemoteLogoutRuntime({

        enabled:true,

        pool,

        assertDatabaseIdentity:remoteDatabaseGuard,

        gatewaySecretHex:
          env.PAISARULE_REMOTE_LOGOUT_GATEWAY_SECRET_HEX,

        recoverySecretHex:
          env.PAISARULE_REMOTE_LOGOUT_RECOVERY_SECRET_HEX,

        connectListener:connectRemoteListener,

        mail:createRemoteLogoutResend({

          apiKey:env.PAISARULE_RESEND_API_KEY,

          timeoutMs:8000
        })
      })

    : createRemoteLogoutRuntime();

  const runtime=
    createOwnerAuthProductionRuntime({

      enabled,

      pool,

      remoteLogoutRuntime,
      assertDatabaseIdentity: async client => {
        const result = await assertDatabaseIdentity(client);
        if (result === false) {
          throw Error("PRODUCTION_DATABASE_IDENTITY_DENIED");
        }
        if (result !== undefined && result !== true) {
          throw Error("PRODUCTION_DATABASE_IDENTITY_DENIED");
        }
        return true;
      },

      gatewaySecretHex:
        env.PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX,

      rateSecretHex:
        env.PAISARULE_OWNER_AUTH_RATE_SECRET_HEX,

      recoveryEnabled,

      recoverySecretHex:
        env.PAISARULE_OWNER_RECOVERY_SECRET_HEX,

      resendApiKey:
        env.PAISARULE_RESEND_API_KEY

    });

  const loginEnabled =
    enabled && loginRequested;

  const disabledRuntime =
    createOwnerAuthProductionRuntime({
      enabled:false
    });

  const sessionValidation =
    createOwnerCloudSessionValidation({

      enabled:loginEnabled,

      sessionRepository:
        loginEnabled
          ? runtime.sessionRepository
          : undefined

    });

  const sessionLifecycle=
    createOwnerCloudSessionLifecycle({

      enabled:loginEnabled,

      sessionRepository:
        loginEnabled
          ? runtime.sessionRepository
          : undefined,

      pool,

      assertDatabaseIdentity

    });

  async function handle(req,res) {

    const remotePath=String(req.url || "").split("?")[0];

    if(REMOTE_ROUTES.includes(remotePath)){

      if(!remoteEnabled){

        res.statusCode=404;

        res.setHeader(
          "Content-Type",
          "application/json"
        );

        res.setHeader(
          "Cache-Control",
          "no-store"
        );

        res.end(JSON.stringify({

          success:false,

          status:"NOT_FOUND"
        }));

        return true;
      }

      return remoteLogoutRuntime.handle(req,res);
    }


    const pathname=
      String(req?.url||"").split("?")[0];

    // PAISARULE D521 CLOUD SESSION VALIDATION
    // Never intercept native LOCAL/USB sessions.

    if (
      pathname === "/owner/auth/session/touch" ||
      pathname === "/owner/auth/session/logout"
    ) {

      if (!railway) return false;

      return sessionLifecycle.handle(req,res);
    }

    if (pathname === "/owner/auth/session") {

      if (!railway) {

        return false;
      }

      return sessionValidation.handle(req,res);
    }

    if (!ROUTES.includes(pathname)) {

      return false;
    }

    // Preserve existing non-Railway local routes.

    if (!railway) {

      return false;
    }

    if (
      RECOVERY_ROUTES.includes(pathname) &&
      !recoveryEnabled
    ) {
      return disabledRuntime.handle(req,res);
    }

    if (
      pathname === "/owner/auth/login" &&
      !loginEnabled
    ) {
      return disabledRuntime.handle(req,res);
    }

    if (!enabled) {

      return runtime.handle(req,res);
    }

    if (

      req.method!=="POST" ||

      req.url!==pathname

    ) {

      return runtime.handle(req,res);
    }

    // Absolute body receive deadline.
    // This timer does not determine authentication,
    // session expiry or any business timestamp.

    let timer;

    function cleanup() {

      if (timer!==undefined) {

        clearTimeout(timer);
        timer=undefined;
      }

      req.removeListener("end",cleanup);
      req.removeListener("close",cleanup);
      req.removeListener("aborted",cleanup);
    }

    try {

      req.once("end",cleanup);
      req.once("close",cleanup);
      req.once("aborted",cleanup);

      timer=setTimeout(()=>{

        cleanup();

        // Close an incomplete/slow request.
        // Do not attempt authentication fallback.

        req.destroy();

      },5000);

      timer.unref();

      return await runtime.handle(req,res);

    } finally {

      cleanup();
    }
  }

  return Object.freeze({

    remoteLogoutEnabled:remoteEnabled,

    startRemoteLogout:()=>remoteLogoutRuntime.start(),

    stopRemoteLogout:()=>remoteLogoutRuntime.stop(),

    remoteLogoutStatus:()=>remoteLogoutRuntime.status(),


    enabled,

    handle

  });
}

module.exports=Object.freeze({

  createOwnerAuthServerBinding

});