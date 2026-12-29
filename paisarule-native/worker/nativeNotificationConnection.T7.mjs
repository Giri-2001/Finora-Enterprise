import {discardNotificationResponse} from "../../paisarule-registration-worker/paisaruleNotificationResponseCleanup.T7.mjs";
import {
 readNotificationBounded
} from "../../paisarule-registration-worker/paisaruleNotificationDeadline.T7.mjs";

import {
 createNativeNotificationGateway
} from "./nativeNotificationGateway.T7.mjs";

import {
 createNativeWorkerAuth
} from "./nativeWorkerAuth.R130.mjs";

const API="https://api.paisarule.com";
const SESSION=API+"/owner/auth/session";

const HEX=/^[a-f0-9]{64}$/i;

async function bindingFor(token){

 const digest=await crypto.subtle.digest(
  "SHA-256",
  new TextEncoder().encode(
   "PAISARULE_NATIVE_BINDING_V1:"+token
  )
 );

 return Array.from(
  new Uint8Array(digest),
  byte=>byte.toString(16).padStart(2,"0")
 ).join("");
}

export function createNativeNotificationConnection({

 existingFetch,

 upstreamFetch=(input,init)=>
  globalThis.fetch(input,init)

}={}){

 if(typeof existingFetch!=="function"||
    typeof upstreamFetch!=="function")
  throw Error("NATIVE_WRITE_CONNECTION_REQUIRED");

 return createNativeNotificationGateway({

  existingFetch,

  async verifyNativeSession({
   authorization,
   request,
   env,
   signal
  }){

   const token=/^Bearer ([a-f0-9]{64})$/.exec(
    authorization||""
   )?.[1];

   if(!token)return null;

   if(!HEX.test(
    env.PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX||""
   )){
    throw Error("SESSION_AUTHORITY_UNAVAILABLE");
   }

   if(signal.aborted)
    throw Error("SESSION_REQUEST_ABORTED");

   const binding=await bindingFor(token);

   if(request.headers.get(
    "X-Paisarule-Session-Binding"
   )!==binding)return null;

   const auth=createNativeWorkerAuth({

    enabled:true,

    secretHex:
     env.PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX,

    resolveTrustedIngress:async()=>{
     throw Error("VERIFY_ONLY");
    },

    upstreamFetch:async(input,init)=>{

     const url=new URL(input);

     if(url.href!==SESSION||
        init?.method!=="GET"||
        new Headers(init.headers).get(
         "authorization"
        )!==authorization){

      throw Error("SESSION_ROUTE_DENIED");
     }

     if(signal.aborted)
      throw Error("SESSION_REQUEST_ABORTED");

           const response=await upstreamFetch(SESSION,{
       ...init,
       signal,
       redirect:"manual",
       credentials:"omit",
       cache:"no-store"
      });

      function checkpoint(){
       if(signal.aborted)
        throw Error("SESSION_REQUEST_ABORTED");
      }

      function discardResponse(){
        discardNotificationResponse(response);
       }

      if(signal.aborted){
       discardResponse();
       checkpoint();
      }

      if(
       response.redirected ||
       (response.status>=300 && response.status<400)
      ){
       discardResponse();
       throw Error("SESSION_REDIRECT_DENIED");
      }

      if(
       !/^application\/json(?:;|$)/i.test(
        response.headers.get("content-type")||""
       ) ||
       !response.body
      ){
       discardResponse();
       throw Error("INVALID_SESSION_RESPONSE");
      }

      const bytes=await readNotificationBounded(
       response.body,
       8192,
       Object.freeze({
        signal,
        checkpoint
       })
      );

      checkpoint();

      // Preserve the original session validator.
      // No session fields are synthesized or trusted here.
      return new Response(bytes,{
       status:response.status,
       headers:{
        "Content-Type":
         response.headers.get("content-type")
       }
      });
    }
   });

   const result=await auth.verifySession(token);

   if(signal.aborted)
    throw Error("SESSION_REQUEST_ABORTED");

   if(result?.success!==true){

    if([
     "SESSION_REQUIRED",
     "SESSION_INVALID"
    ].includes(result?.status)){
     return null;
    }

    throw Error("SESSION_SERVICE_UNAVAILABLE");
   }

   if(result.status!=="OWNER_SESSION_VALID"||
      result.role!=="OWNER")return null;

   if(result.binding!==undefined&&
      result.binding!==binding)return null;

   const databaseNow=Date.parse(
    result.databaseNow||""
   );

   const expiresAt=Date.parse(
    result.expiresAt||""
   );

   if(!Number.isFinite(databaseNow)||
      !Number.isFinite(expiresAt)||
      expiresAt<=databaseNow)return null;

   return Object.freeze({
    success:true,
    status:"OWNER_SESSION_VALID",
    role:"OWNER",
    ownerId:result.ownerId,
    businessId:result.businessId,
    branchId:result.branchId,
    binding
   });
  },

  async fetchUpstream(input,init){

   if(init.signal?.aborted)
    throw Error("WRITE_REQUEST_ABORTED");

   const response=await upstreamFetch(
    input,
    {
     ...init,
     redirect:"manual",
     credentials:"omit",
     cache:"no-store"
    }
   );

   if(init.signal?.aborted){
     discardNotificationResponse(response);
     throw Error("WRITE_REQUEST_ABORTED");
    }

    if(response.redirected){
     discardNotificationResponse(response);
     throw Error("UNEXPECTED_REDIRECT");
    }

   return response;
  }
 });
}