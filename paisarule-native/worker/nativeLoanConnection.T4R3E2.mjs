import {
 createNativeLoanGateway
} from "./nativeLoanGateway.T4R3D.mjs";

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

export function createNativeLoanConnection({

 existingFetch,

 upstreamFetch=(input,init)=>
  globalThis.fetch(input,init)

}={}){

 if(typeof existingFetch!=="function"||
    typeof upstreamFetch!=="function")
  throw Error("NATIVE_WRITE_CONNECTION_REQUIRED");

 const loanFetch=createNativeLoanGateway({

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

     return upstreamFetch(SESSION,{
      ...init,
      signal,
      redirect:"manual",
      credentials:"omit",
      cache:"no-store"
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

   if(response.redirected)
    throw Error("UNEXPECTED_REDIRECT");

   return response;
  }
 });

 return async function handle(request,env={},context){

  const url=new URL(request.url);

  const root="/native/v1/owner/storage/loans";

  const isLoanPath=[
   url.pathname===root,
   url.pathname.startsWith(root+"/")
  ].some(Boolean);

  const collectionRoot="/native/v1/owner/storage/collections";

  const isCollectionPath=
   url.pathname===collectionRoot ||
   url.pathname.startsWith(collectionRoot+"/");

  if(isLoanPath || isCollectionPath){

   if(env.PAISARULE_NATIVE_ENABLED!=="1"){

    return new Response(
     JSON.stringify({
      success:false,
      status:"NATIVE_LOAN_NOT_RELEASED"
     }),
     {
      status:503,
      headers:{
       "content-type":"application/json",
       "cache-control":"no-store"
      }
     }
    );
   }

   return loanFetch(request,env);
  }

  return existingFetch(request,env,context);
 };
}
