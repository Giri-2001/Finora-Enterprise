import {
  recoveryFlowBinding
} from "./ownerRecoveryTransport.R198V26K.mjs";

import {
  projectBrowserRecovery,
  clearRecoveryCookie
} from "./ownerRecoveryCookie.R198V26I.mjs";
import {
  recoveryConflict
} from "../paisarule-api/remote-logout/remoteLogoutClientContract.R122.mjs";

const ORIGIN="https://paisarule.com";

const COOKIE="__Host-paisarule_owner";

const LOGIN="/owner/auth/login";

const SESSION="/owner/auth/session";

const TOUCH=SESSION+"/touch";

const LOGOUT=SESSION+"/logout";

const ROUTES=new Map([

  [LOGIN,"POST"],

  [SESSION,"GET"],

  [TOUCH,"POST"],

  [LOGOUT,"POST"]

]);

const validToken=value=>

  typeof value==="string" &&
  /^[a-f0-9]{64}$/.test(value);

const validUuid=value=>

  typeof value==="string" &&

  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);

function readCookie(request){

  const raw=request.headers.get("cookie")||"";

  const values=[];

  for(const part of raw.split(";")){

    const item=part.trim();

    if(item.startsWith(COOKIE+"=")){

      values.push(
        item.slice(COOKIE.length+1)
      );
    }
  }

  if(values.length===0){

    return {kind:"MISSING"};
  }

  if(

    values.length!==1 ||

    !validToken(values[0])

  ){

    return {kind:"INVALID"};
  }

  return {

    kind:"VALID",

    token:values[0]

  };
}

function cookieValue(token,maxAge){

  return COOKIE+"="+token+

    "; Path=/"+

    "; Max-Age="+maxAge+

    "; Secure"+

    "; HttpOnly"+

    "; SameSite=Strict";
}

function reply(status,data,cookie){

  const headers=new Headers({

    "Content-Type":
      "application/json; charset=utf-8",

    "Cache-Control":"no-store",

    "Pragma":"no-cache",

    "X-Content-Type-Options":"nosniff",

    "Referrer-Policy":"no-referrer",

    "Vary":"Cookie"

  });

  if(cookie){

    for(const value of Array.isArray(cookie)?cookie:[cookie]){
      headers.append("Set-Cookie",value);
    }
  }

  return new Response(

    JSON.stringify(data),

    {status,headers}

  );
}

function deny(status,error,cookie){

  return reply(status,{

    success:false,

    status:error,

    error

  },cookie);
}

function expiryValid(value){

  return typeof value==="string" &&

    Number.isFinite(Date.parse(value));
}

async function parseResponse(response){

  if(!/^application\/json(?:;|$)/i.test(

    response.headers.get("content-type")||""

  )){

    throw Error("INVALID_UPSTREAM_RESPONSE");
  }

  const reader=response.body?.getReader();

  if(!reader){

    throw Error("EMPTY_UPSTREAM_RESPONSE");
  }

  const chunks=[];

  let length=0;

  try{

    while(true){

      const item=await reader.read();

      if(item.done)break;

      length+=item.value.byteLength;

      if(length>8192){

        void reader.cancel().catch(()=>{});

        throw Error("RESPONSE_TOO_LARGE");
      }

      chunks.push(item.value);
    }

  }finally{

    reader.releaseLock();
  }

  const bytes=new Uint8Array(length);

  let offset=0;

  for(const chunk of chunks){

    bytes.set(chunk,offset);

    offset+=chunk.byteLength;
  }

  return JSON.parse(

    new TextDecoder("utf-8",{

      fatal:true

    }).decode(bytes)

  );
}

async function sessionBinding(token){

  const bytes=await crypto.subtle.digest(

    "SHA-256",

    new TextEncoder().encode(
      "PAISARULE_BROWSER_BINDING_V1:"+token
    )

  );

  return Array.from(
    new Uint8Array(bytes),
    x=>x.toString(16).padStart(2,"0")
  ).join("");
}
export function createBrowserSessionGateway({

  existingFetch

}){

  if(typeof existingFetch!=="function"){

    throw Error("EXISTING_GATEWAY_REQUIRED");
  }

  return async function handle(request,env,ctx){

    const url=new URL(request.url);

    const path=url.pathname;

    if(!ROUTES.has(path)){

      // Registration and Password Setup stay unchanged.

      return existingFetch(request,env,ctx);
    }

    if(

      url.origin!==ORIGIN ||

      url.href.includes("?")

    ){

      return deny(400,"INVALID_REQUEST");
    }

    const method=ROUTES.get(path);

    if(request.method!==method){

      return deny(405,"METHOD_NOT_ALLOWED");
    }

    const origin=request.headers.get("origin");

    const site=request.headers.get("sec-fetch-site");

    if(

      (origin!==null && origin!==ORIGIN) ||

      (method==="POST" && origin!==ORIGIN) ||

      (site!==null && site!=="same-origin")

    ){

      return deny(

        403,

        "REQUEST_NOT_AUTHORIZED"

      );
    }

    // Browser mode must not accept a second,
    // caller-supplied bearer identity.

    if(request.headers.has("authorization")){

      return deny(400,"INVALID_REQUEST");
    }

    const cookie=readCookie(request);

    if(cookie.kind==="INVALID" && path!==LOGIN){

      return deny(401,"SESSION_INVALID");
    }

    try{

      if(path===LOGIN){

        if(request.headers.get("x-paisarule-browser-session")!=="1"){

          return deny(409,"BROWSER_UPDATE_REQUIRED");
        }

        // Recover or explicitly logout an existing
        // cookie session before creating another.

        if(cookie.kind==="VALID"){

          const checkHeaders=new Headers({

            Accept:"application/json",

            Authorization:"Bearer "+cookie.token

          });

          const checked=await existingFetch(

            new Request(ORIGIN+SESSION,{

              method:"GET",

              headers:checkHeaders

            }),

            env,

            ctx

          );

          const checkedData=await parseResponse(
            checked
          );

          if(

            checked.status===200 &&

            checkedData?.success===true &&

            checkedData?.status==="OWNER_SESSION_VALID" &&

            checkedData?.role==="OWNER"

          ){

            return deny(
              409,
              "SESSION_RECOVERY_REQUIRED"
            );
          }

          if(

            checked.status!==401 ||

            checkedData?.success!==false ||

            !["SESSION_INVALID","SESSION_REQUIRED"]
              .includes(
                checkedData.error ||
                checkedData.status
              )

          ){

            return deny(
              503,
              "SESSION_SERVICE_UNAVAILABLE"
            );
          }

          // The previous token is no longer authorized.
          // The original login repository still
          // enforces the single active session rule.
        }

        const headers=new Headers(request.headers);

        headers.delete("cookie"); headers.delete("x-paisarule-browser-session"); const upstream=await existingFetch(

          new Request(request,{headers}),

          env,

          ctx

        );

        const data=await parseResponse(upstream);

        if(upstream.status!==200){

          if(upstream.status===403){

            const restriction=
              projectTask2OwnerRestriction(data);

            if(restriction){

              return reply(
                403,
                restriction,
                clearRecoveryCookie()
              );
            }
          }

          const status=String(

            data?.status||data?.error||""

          );

          const permitted=new Set([

            "INVALID_CREDENTIALS",

            "ALREADY_LOGGED_IN",

            "INVALID_REQUEST",

            "RATE_LIMITED",

            "REQUEST_NOT_AUTHORIZED",

            "OWNER_LOGIN_UNAVAILABLE",

            "NOT_FOUND",

            "METHOD_NOT_ALLOWED"

          ]);

          const safe=permitted.has(status)

            ?status

            :"OWNER_LOGIN_UNAVAILABLE";

          const code=[

            400,401,403,404,405,409,413,415,429,503

          ].includes(upstream.status)

            ?upstream.status

            :503;

          if (
            code===409 &&
            safe==="ALREADY_LOGGED_IN" &&
            env?.PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED==="1"
          ){

            const conflict=recoveryConflict(data);

            if(conflict.recoveryAvailable===true){

              const remaining=
                Date.parse(conflict.recoveryExpiresAt)-
                Date.now();

              if(remaining>0 && remaining<=660000){

                const projected = projectBrowserRecovery(conflict);

                if(projected){
                  return reply(
                    409,
                    {
                      ...projected.publicData,
                      flowBinding:await recoveryFlowBinding(conflict)
                    },
                    projected.setCookie
                  );
                }
              }
            }
          }

          return deny(code,safe,clearRecoveryCookie());
        }

        if(

          data?.success!==true || data.status!=="OWNER_LOGGED_IN" || data.role!=="OWNER" || !validToken(data.sessionToken) ||

          !validUuid(data.ownerId) ||

          !validUuid(data.businessId) ||

          !validUuid(data.branchId) ||

          !validUuid(data.sessionId) ||

          typeof data.username!=="string" ||

          !expiryValid(data.expiresAt)

        ){

          return deny(

            503,

            "OWNER_LOGIN_UNAVAILABLE"

          );
        }

        // Token goes ONLY to an HttpOnly cookie.
        // Never return it in browser-readable JSON.

        return reply(200,{

          success:true,

          status:"OWNER_LOGGED_IN", role:"OWNER", binding:await sessionBinding(data.sessionToken), ownerId:data.ownerId,

          businessId:data.businessId,

          branchId:data.branchId,

          sessionId:data.sessionId,

          username:data.username,

          expiresAt:data.expiresAt

        },[
          cookieValue(data.sessionToken,2592000),
          clearRecoveryCookie()
        ]);
      }

      if(cookie.kind!=="VALID"){

        if(
          path===SESSION &&
          request.method==="GET" &&
          request.headers.get(
            "x-paisarule-session-status-only"
          )==="1"
        ){
          return reply(200,{
            success:true,
            authenticated:false,
            status:"NOT_AUTHENTICATED"
          });
        }

        return deny(401,"SESSION_REQUIRED");
      }

      const headers=new Headers(request.headers);

      headers.delete("cookie");

      const binding=await sessionBinding(cookie.token);

      if(path!==SESSION){

        if(request.headers.get("x-paisarule-session-binding")!==binding){

          return deny(409,"SESSION_CHANGED");
        }
      }

      headers.delete("x-paisarule-session-binding");

      headers.delete("x-paisarule-browser-session");

      headers.set(

        "Authorization",

        "Bearer "+cookie.token

      );

      // Reuse existing validated session gateway.
      // Server remains authoritative.

      const upstream=await existingFetch(

        new Request(request,{headers}),

        env,

        ctx

      );

      const data=await parseResponse(upstream);

      if(upstream.status===401){

        return deny(401,"SESSION_INVALID");
      }

      if(

        upstream.status!==200 ||

        data?.success!==true

      ){

        // Network/server failure must NOT remove
        // an otherwise recoverable browser session.

        return deny(

          503,

          "SESSION_SERVICE_UNAVAILABLE"

        );
      }

      if(path===LOGOUT){

        if(data.status!=="OWNER_LOGGED_OUT"){

          return deny(

            503,

            "SESSION_SERVICE_UNAVAILABLE"

          );
        }

        // Clear cookie only after confirmed revocation.

        return reply(200,{
          success:true,
          status:"OWNER_LOGGED_OUT"
        },cookieValue("",0));
      }

      const expected=path===TOUCH

        ?"OWNER_SESSION_RENEWED"

        :"OWNER_SESSION_VALID";

      if(

        data.status!==expected ||

        data.role!=="OWNER" ||

        !validUuid(data.ownerId) ||

        !validUuid(data.branchId) ||

        (path===SESSION && !validUuid(data.businessId)) ||

        !expiryValid(data.databaseNow) ||

        !expiryValid(data.expiresAt) ||

        Date.parse(data.expiresAt)<=

          Date.parse(data.databaseNow)

      ){

        return deny(

          503,

          "SESSION_SERVICE_UNAVAILABLE"

        );
      }

      const remaining=Math.min(

        3600,

        Math.max(

          1,

          Math.ceil((

            Date.parse(data.expiresAt) -

            Date.parse(data.databaseNow)

          )/1000)

        )

      );

      return reply(200,{

        success:true,

        status:expected, role:"OWNER", binding, ownerId:data.ownerId,

        branchId:data.branchId,

        ...(path===SESSION
          ? { businessId:data.businessId }
          : {}),

        ...(path===SESSION
          ? projectOwnerDisplayIdentity(data)
          : {}),
        databaseNow:data.databaseNow,

        expiresAt:data.expiresAt

      },

      // Read-only recovery never renews the cookie.
      // Actual activity touch can extend its lifetime.

      undefined

      );

    }catch{

      return deny(

        503,

        "SESSION_SERVICE_UNAVAILABLE"

      );
    }
  };
}

function projectOwnerDisplayIdentity(data) {

  const keys=[
    "ownerName",
    "businessName",
    "loginAt"
  ];

  const present=keys.filter(
    key=>Object.prototype.hasOwnProperty.call(data,key)
  );

  if(present.length===0){

    return {};
  }

  if(present.length!==keys.length){

    throw new Error("PARTIAL_OWNER_DISPLAY_IDENTITY");
  }

  function validName(value){

    return (
      typeof value==="string" &&
      value.length>0 &&
      value.length<=256 &&
      value===value.trim() &&
      !/[\u0000-\u001f\u007f]/.test(value)
    );
  }

  function validTime(value){

    if(
      typeof value!=="string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    ){
      return false;
    }

    const time=new Date(value);

    return (
      Number.isFinite(time.getTime()) &&
      time.toISOString()===value
    );
  }

  if(
    !validName(data.ownerName) ||
    !validName(data.businessName) ||
    !validTime(data.loginAt) ||
    !validTime(data.databaseNow) ||
    Date.parse(data.loginAt)>Date.parse(data.databaseNow)
  ){

    throw new Error("INVALID_OWNER_DISPLAY_IDENTITY");
  }

    const hasBranchName =
    Object.prototype.hasOwnProperty.call(
      data, "branchName"
    );

  const hasUsername =
    Object.prototype.hasOwnProperty.call(
      data, "username"
    );

  if (hasBranchName !== hasUsername) {
    throw Error("PARTIAL_OWNER_SETTINGS_IDENTITY");
  }

  if (
    hasBranchName &&
    (
      !validName(data.branchName) ||
      data.branchName.length > 80 ||
      typeof data.username !== "string" ||
      !/^[a-z0-9._]{3,64}$/.test(data.username)
    )
  ) {
    throw Error("INVALID_OWNER_SETTINGS_IDENTITY");
  }

  return {
    ...(hasBranchName
      ? {
          branchName:data.branchName,
          username:data.username
        }
      : {}),
    ownerName:data.ownerName,
    businessName:data.businessName,
    loginAt:data.loginAt
  };
}

// TASK2_RESTRICTION_PROJECTION_BEGIN

function projectTask2OwnerRestriction(data) {

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    data.success !== false ||
    ![
      "OWNER_ACCESS_BLOCKED",
      "OWNER_ACCESS_MAINTENANCE"
    ].includes(data.status)
  ) {
    return null;
  }

  for (const key of ["startsAt","endsAt"]) {

    const value=data[key];

    if (
      typeof value !== "string" ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString() !== value
    ) {
      return null;
    }
  }

  if (
    Date.parse(data.endsAt) <=
    Date.parse(data.startsAt)
  ) {
    return null;
  }

  for (const key of [
    "sessionToken",
    "bearerToken",
    "recoveryToken",
    "authorization",
    "binding",
    "flowBinding",
    "intentId",
    "challengeId"
  ]) {

    if (key in data) {
      return null;
    }
  }

  return Object.freeze({
    success:false,
    status:data.status,
    startsAt:data.startsAt,
    endsAt:data.endsAt
  });
}

// TASK2_RESTRICTION_PROJECTION_END
