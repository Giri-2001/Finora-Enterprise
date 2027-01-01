"use strict";

const {TextDecoder}=require("node:util");

const {
  createOwnerAuthSignedGatewayHttp
}=require("./ownerAuthSignedGatewayHttp.D521.js");

const {
  createOwnerAuthNonceRepository
}=require("./ownerAuthNonceRepository.D521.js");

const {
  createOwnerAuthRateLimitRepository
}=require("./ownerAuthRateLimitRepository.D521.js");

const {
  createAtomicOwnerActivationRepository
}=require("./ownerActivationRepository.R25.js");

const {
  createOwnerLoginRepository
}=require("./ownerLoginRepository.R29.js");

const {
  createOwnerEligibleSessionRepository
}=require("./ownerEligibleSessionRepository.D521.js");

const {
  createOwnerDatabaseSessionAuthority
}=require("./ownerDatabaseSessionAuthority.D521.js");

const {
  createOwnerPasswordSetupProductionRoute
}=require("./ownerPasswordSetupProductionRoute.D521.js");

const {
  ROUTES: RECOVERY_ROUTES,
  createPaisaruleRecoveryRuntime
}=require("./paisaruleRecoveryRuntime.D521.js");

const SETUP_PATH=
  "/registration/owner/setup-password";

const LOGIN_PATH=
  "/owner/auth/login";

const ROUTES=Object.freeze([
  SETUP_PATH,
  LOGIN_PATH,
  ...RECOVERY_ROUTES
]);

function respond(res,status,body) {

  res.statusCode=status;

  res.setHeader(
    "Content-Type",
    "application/json; charset=utf-8"
  );

  res.setHeader("Cache-Control","no-store");
  res.setHeader("Pragma","no-cache");
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Referrer-Policy","no-referrer");

  res.end(JSON.stringify(body));
}

function denied(res,status,error) {

  respond(res,status,{
    success:false,
    error
  });
}

async function readLoginBody(req) {

  const chunks=[];

  let bytes=0;

  for await (const chunk of req) {

    if (!Buffer.isBuffer(chunk)) {
      throw Error("INVALID_BODY");
    }

    bytes+=chunk.length;

    if (bytes>1024) {
      throw Error("INVALID_BODY");
    }

    chunks.push(chunk);
  }

  const body=JSON.parse(

    new TextDecoder(
      "utf-8",
      {fatal:true}
    ).decode(Buffer.concat(chunks))

  );

  if (

    !body ||
    typeof body!=="object" ||
    Array.isArray(body) ||

    Object.keys(body).sort().join(",")
      !=="password,username" ||

    typeof body.username!=="string" ||
    typeof body.password!=="string"

  ) {
    throw Error("INVALID_BODY");
  }

  const username=
    body.username.trim().toLowerCase();

  const password=body.password;

  if (

    !/^[a-z0-9._]{3,64}$/.test(username) ||

    password.length<12 ||
    password.length>128 ||

    Buffer.byteLength(password,"utf8")>256 ||

    /[\u0000-\u001f\u007f]/.test(password)

  ) {
    throw Error("INVALID_CREDENTIALS");
  }

  return {username,password};
}

function recoveryConflictResponse(result){

  const fallback={
    success:false,
    status:"ALREADY_LOGGED_IN"
  };

  const uuid=
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

  const mask=
    /^(?:[a-z0-9][a-z0-9._+-]{2}xxx[a-z0-9._+-]{3}|[a-z0-9]xxx[a-z0-9._+-]|xxx)@gmail\.com$/;

  if(
    result?.recoveryAvailable!==true ||
    typeof result.intentId!=="string" ||
    !uuid.test(result.intentId) ||
    typeof result.recoveryToken!=="string" ||
    !/^[a-f0-9]{64}$/.test(result.recoveryToken) ||
    typeof result.maskedEmail!=="string" ||
    !mask.test(result.maskedEmail) ||
    typeof result.recoveryExpiresAt!=="string" ||
    !Number.isFinite(
      Date.parse(result.recoveryExpiresAt)
    )
  ){
    return fallback;
  }

  function safeText(value,fallback=null){

    if(
      typeof value!=="string" ||
      !value.trim() ||
      value.length>128 ||
      /[\u0000-\u001f\u007f<>\u202a-\u202e\u2066-\u2069]/.test(value)
    ){
      return fallback;
    }

    return value.trim();
  }

  function safeTime(value){

    if(
      typeof value!=="string" ||
      !Number.isFinite(Date.parse(value))
    ){
      return null;
    }

    return new Date(value).toISOString();
  }

  const device=result.device || {};
  const location=device.location || {};

  return {

    ...fallback,

    recoveryAvailable:true,

    intentId:result.intentId,

    recoveryToken:result.recoveryToken,

    maskedEmail:result.maskedEmail,

    recoveryExpiresAt:
      result.recoveryExpiresAt,

    device:{

      deviceName:
        safeText(device.deviceName,"Previous Device"),

      platform:
        ["WEBSITE","WINDOWS_EXE","ANDROID_APK"]
          .includes(device.platform)
            ? device.platform
            : "UNKNOWN",

      operatingSystem:
        safeText(device.operatingSystem),

      client:
        safeText(device.client),

      loginAt:safeTime(device.loginAt),

      lastActivityAt:
        safeTime(device.lastActivityAt),

      expiresAt:safeTime(device.expiresAt),

      location:
        location.approximate===true
          ? {
              city:safeText(location.city),
              region:safeText(location.region),
              countryCode:
                typeof location.countryCode==="string" &&
                /^[A-Z]{2}$/.test(location.countryCode)
                  ? location.countryCode
                  : null,
              approximate:true
            }
          : null
    }
  };
}

function createOwnerAuthDispatch({

  enabled=false,
  gateway,
  rateLimits,
  setupRoute,
  login,
  recoveryRuntime

}={}) {

  if (enabled!==true) {

    return Object.freeze({

      enabled:false,

      async handle(req,res) {

        const pathname=
          String(req?.url||"").split("?")[0];

        if (!ROUTES.includes(pathname)) {
          return false;
        }

        denied(res,404,"NOT_FOUND");

        return true;
      }
    });
  }

  if (

    !gateway ||

    typeof gateway.authenticate!=="function" ||
    typeof gateway.verifiedIp!=="function" ||

    !rateLimits ||

    typeof rateLimits.allowLoginIp!=="function" ||

    typeof rateLimits.allowLoginUsername
      !=="function" ||

    typeof setupRoute!=="function" ||

    typeof login!=="function"

  ) {

    throw Error("OWNER_AUTH_DEPENDENCIES_REQUIRED");
  }

  async function handle(req,res) {

    const pathname=
      String(req?.url||"").split("?")[0];

    if (!ROUTES.includes(pathname)) {
      return false;
    }

    try {

      if (
        req.method!=="POST" ||
        req.url!==pathname
      ) {

        denied(res,404,"NOT_FOUND");

        return true;
      }

      const verified=
        await gateway.authenticate(req);

      if (!verified) {

        denied(res,403,"REQUEST_NOT_AUTHORIZED");

        return true;
      }

      const ip=gateway.verifiedIp(verified);

      if (RECOVERY_ROUTES.includes(pathname)) {

        if (!recoveryRuntime) {

          denied(res,404,"NOT_FOUND");

          return true;

        }

        await recoveryRuntime.handle(
          verified,
          res,
          gateway
        );

        return true;

      }

      if (pathname===SETUP_PATH) {

        await setupRoute(verified,res);

        return true;
      }

      if (
        await rateLimits.allowLoginIp(ip)
          !==true
      ) {

        denied(res,429,"RATE_LIMITED");

        return true;
      }

      let credentials;

      try {

        credentials=await readLoginBody(verified);

      } catch {

        denied(res,400,"INVALID_CREDENTIALS");

        return true;
      }

      if (

        await rateLimits.allowLoginUsername(
          credentials.username
        )!==true

      ) {

        denied(res,429,"RATE_LIMITED");

        return true;
      }

      const result=await login(
        credentials,
        Object.freeze({
          trustedIngress:true,
          trustedIp:ip
        })
      );

      if (
        result?.success===false &&
        result.status==="ALREADY_LOGGED_IN"
      ) {

        respond(
          res,
          409,
          recoveryConflictResponse(result)
        );

        return true;
      }

      if (
        result?.success===false &&
        (
          result.status==="OWNER_ACCESS_BLOCKED" ||
          result.status==="OWNER_ACCESS_MAINTENANCE"
        )
      ) {

        respond(res,403,{
          success:false,
          status:result.status,
          startsAt:result.startsAt,
          endsAt:result.endsAt
        });

        return true;
      }

      if (
        result?.success===false &&
        result.status==="INVALID_CREDENTIALS"
      ) {

        denied(res,401,"INVALID_CREDENTIALS");

        return true;
      }

      if (

        result?.success!==true ||

        result.status!=="OWNER_LOGGED_IN" ||

        result.role!=="OWNER" ||

        typeof result.sessionToken!=="string" ||

        !/^[a-f0-9]{64}$/.test(
          result.sessionToken
        ) ||

        typeof result.ownerId!=="string" ||
        typeof result.branchId!=="string" ||
        typeof result.businessId!=="string" ||
        typeof result.sessionId!=="string" ||
        typeof result.username!=="string" ||
        typeof result.expiresAt!=="string"

      ) {

        denied(res,503,"OWNER_AUTH_UNAVAILABLE");

        return true;
      }

      respond(res,200,{

        success:true,

        status:"OWNER_LOGGED_IN",

        role:"OWNER",

        ownerId:result.ownerId,

        businessId:result.businessId,

        branchId:result.branchId,

        username:result.username,

        sessionId:result.sessionId,

        sessionToken:result.sessionToken,

        expiresAt:result.expiresAt
      });

      return true;

    } catch {

      if (
        !res.headersSent &&
        !res.writableEnded
      ) {

        denied(res,503,"OWNER_AUTH_UNAVAILABLE");

      } else if (!res.writableEnded) {

        res.destroy();
      }

      return true;
    }
  }

  return Object.freeze({

    enabled:true,

    handle
  });
}

function createOwnerAuthProductionRuntime({

  enabled=false,

  pool,

  assertDatabaseIdentity,

  gatewaySecretHex,

  rateSecretHex,

  recoveryEnabled=false,

  recoverySecretHex,

  resendApiKey,

  remoteLogoutRuntime=null

}={}) {

  if (enabled!==true) {
    return createOwnerAuthDispatch();
  }

  if (

    !pool ||

    typeof pool.connect!=="function" ||

    typeof assertDatabaseIdentity!=="function" ||

    typeof gatewaySecretHex!=="string" ||

    !/^[a-fA-F0-9]{64}$/.test(gatewaySecretHex) ||

    typeof rateSecretHex!=="string" ||

    !/^[a-fA-F0-9]{64}$/.test(rateSecretHex) ||

    gatewaySecretHex.toLowerCase()===
      rateSecretHex.toLowerCase()

  ) {

    throw Error(
      "OWNER_AUTH_PRODUCTION_DEPENDENCIES_REQUIRED"
    );
  }

  const nonceAdmission=
    createOwnerAuthNonceRepository({

      pool,

      assertDatabaseIdentity
    });

  const gateway=
    createOwnerAuthSignedGatewayHttp({

      secret:Buffer.from(gatewaySecretHex,"hex"),

      nonceAdmission
    });

  const rateLimits=
    createOwnerAuthRateLimitRepository({

      pool,

      assertDatabaseIdentity,

      rateSecretHex
    });

  const activation=
    createAtomicOwnerActivationRepository({

      assertDatabaseIdentity
    });

  const remoteEnabled=
    remoteLogoutRuntime?.enabled===true;

  if (
    remoteEnabled &&
    typeof remoteLogoutRuntime.loginRepository?.login
      !=="function"
  ) {
    throw Error("REMOTE_LOGIN_REPOSITORY_REQUIRED");
  }

  const loginRepository=
    remoteEnabled
      ? remoteLogoutRuntime.loginRepository
      : createOwnerLoginRepository({
          assertDatabaseIdentity
        });

  const sessionRepository=
    createOwnerEligibleSessionRepository({

      pool,

      assertDatabaseIdentity
    });

  const authority=
    createOwnerDatabaseSessionAuthority({

      lookupByTokenDigest:
        sessionRepository.lookupByTokenDigest
    });

  const setupRoute=
    createOwnerPasswordSetupProductionRoute({

      enabled:true,

      activationReady:true,

      allowedOrigin:"https://paisarule.com",

      pool,

      localDevelopment:false,

      rateLimit:req=>

        rateLimits.allowSetupIp(
          gateway.verifiedIp(req)
        ),

      tokenRateLimit:token=>

        rateLimits.allowSetupToken(token),

      activate:args=>

        activation.activate({

          ...args,

          pool
        })
    });

  let recoveryRuntime;

  if (recoveryEnabled===true) {

    if (
      typeof recoverySecretHex!=="string" ||
      !/^[a-fA-F0-9]{64}$/.test(recoverySecretHex) ||
      recoverySecretHex.toLowerCase()===
        gatewaySecretHex.toLowerCase() ||
      recoverySecretHex.toLowerCase()===
        rateSecretHex.toLowerCase() ||
      typeof resendApiKey!=="string" ||
      !resendApiKey.trim()
    ) {

      throw Error("RECOVERY_DEPENDENCIES_REQUIRED");

    }

    recoveryRuntime=createPaisaruleRecoveryRuntime({

      pool,

      assertDatabaseIdentity,

      recoverySecretHex,

      resendApiKey

    });

  }

  const dispatch=createOwnerAuthDispatch({

    enabled:true,

    gateway,

    rateLimits,

    setupRoute,

    recoveryRuntime,

    login:(credentials,context)=>

      loginRepository.login({

        ...credentials,

        pool,

        context:remoteEnabled
          ? context
          : null
      })
  });

  return Object.freeze({

    enabled:true,

    handle:dispatch.handle,

    authority,

    sessionRepository
  });
}

module.exports=Object.freeze({

  createOwnerAuthDispatch,

  createOwnerAuthProductionRuntime
});