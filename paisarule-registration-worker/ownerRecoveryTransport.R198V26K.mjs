import {
  readRecoveryCookie
} from "./ownerRecoveryCookie.R198V26I.mjs";

import {
  validateRecoveryRequest
} from "../paisarule-api/remote-logout/remoteLogoutClientContract.R122.mjs";

// PAISARULE_R198V26K_BROWSER_OTP_TRANSPORT

const ORIGIN="https://paisarule.com";

const ROUTES=Object.freeze({
  SEND:"/owner/auth/remote-logout/send",
  VERIFY:"/owner/auth/remote-logout/verify",
  CANCEL:"/owner/auth/remote-logout/cancel"
});

const UUID=
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const HEX=/^[a-f0-9]{64}$/;

function deny(httpStatus,status){
  return Object.freeze({
    ok:false,
    httpStatus,
    status
  });
}

// Public flow binding is not an authentication token.
// Private recovery credentials remain in HttpOnly cookie.
export async function recoveryFlowBinding(privateData){

  if(
    !privateData ||
    typeof privateData.intentId!=="string" ||
    !UUID.test(privateData.intentId) ||
    typeof privateData.recoveryToken!=="string" ||
    !HEX.test(privateData.recoveryToken)
  ){
    return null;
  }

  const message=new TextEncoder().encode(
    "PAISARULE_BROWSER_RECOVERY_FLOW_V1:"+
    privateData.intentId+":"+
    privateData.recoveryToken
  );

  const digest=await crypto.subtle.digest(
    "SHA-256",
    message
  );

  return Array.from(
    new Uint8Array(digest),
    byte=>byte.toString(16).padStart(2,"0")
  ).join("");
}

export async function prepareBrowserOtpRequest(
  request,
  operation,
  input,
  now=Date.now()
){

  if(
    !Object.prototype.hasOwnProperty.call(
      ROUTES,operation
    )
  ){
    return deny(400,"INVALID_REQUEST");
  }

  const url=new URL(request.url);

  if(
    url.origin!==ORIGIN ||
    url.pathname!==ROUTES[operation] ||
    url.href.includes("?") ||
    url.hash ||
    request.headers.has("authorization") ||
    request.headers.has("content-encoding") ||
    request.headers.has("transfer-encoding")
  ){
    return deny(400,"INVALID_REQUEST");
  }

  if(request.method!=="POST"){
    return deny(405,"METHOD_NOT_ALLOWED");
  }

  if(
    request.headers.get("origin")!==ORIGIN ||
    request.headers.get("sec-fetch-site")
      !=="same-origin" ||
    request.headers.get("x-paisarule-browser-session")
      !=="1"
  ){
    return deny(403,"REQUEST_NOT_AUTHORIZED");
  }

  const contentType=request.headers.get(
    "content-type"
  )?.split(";")[0].trim().toLowerCase();

  if(contentType!=="application/json"){
    return deny(415,"INVALID_CONTENT_TYPE");
  }

  if(
    !input ||
    typeof input!=="object" ||
    Array.isArray(input)
  ){
    return deny(400,"INVALID_REQUEST");
  }

  const keys=Object.keys(input).sort().join(",");

  const expected=operation==="VERIFY"
    ?"challengeId,code,flowBinding"
    :"flowBinding";

  if(
    keys!==expected ||
    typeof input.flowBinding!=="string" ||
    !HEX.test(input.flowBinding)
  ){
    return deny(400,"INVALID_REQUEST");
  }

  const recovery=readRecoveryCookie(
    request,now
  );

  if(recovery.kind!=="VALID"){
    return deny(
      401,"RECOVERY_INTENT_EXPIRED"
    );
  }

  const binding=await recoveryFlowBinding(
    recovery
  );

  if(binding!==input.flowBinding){
    return deny(
      409,"RECOVERY_FLOW_CHANGED"
    );
  }

  if(operation==="CANCEL"){
    return Object.freeze({
      ok:true,
      operation:"CANCEL"
    });
  }

  const privateBody={
    intentId:recovery.intentId,
    recoveryToken:recovery.recoveryToken
  };

  if(operation==="VERIFY"){

    if(
      typeof input.challengeId!=="string" ||
      !UUID.test(input.challengeId) ||
      typeof input.code!=="string" ||
      !/^[0-9]{6}$/.test(input.code)
    ){
      return deny(400,"INVALID_REQUEST");
    }

    privateBody.challengeId=input.challengeId;
    privateBody.code=input.code;
  }

  const checked=validateRecoveryRequest(
    operation,privateBody
  );

  if(!checked){
    return deny(400,"INVALID_REQUEST");
  }

  // Privileged Worker use only.
  // Never return this object in browser JSON.
  return Object.freeze({
    ok:true,
    operation,
    upstreamBody:Object.freeze(checked)
  });
}