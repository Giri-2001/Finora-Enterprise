import {
 createNativeCustomerPhotoGateway
} from "./nativeCustomerPhotoGateway.T3R17.mjs";

import {
 createNativeWorkerAuth
} from "./nativeWorkerAuth.R130.mjs";

import {
 ROUTE,
 readBounded,
 createPhotoReadProtocol
} from "../../paisarule-registration-worker/paisarulePhotoReadProtocol.D521.mjs";

const API="https://api.paisarule.com";
const SHA=/^[a-f0-9]{64}$/i;

export function createNativeCustomerPhotoConnection({
 existingFetch,
 authFactory=createNativeWorkerAuth,
 protocolFactory=createPhotoReadProtocol,
 upstreamFetch=(input,init)=>globalThis.fetch(input,init)
}={}){

 return createNativeCustomerPhotoGateway({

  existingFetch,

  async verifyNativeSession({authorization,env}){

   const token=/^Bearer ([a-f0-9]{64})$/.exec(
    authorization||""
   )?.[1];

   if(!token||
      !SHA.test(env.PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX||"")||
      !SHA.test(env.PAISARULE_PRIVATE_PHOTO_READ_SECRET||""))
    return null;

   const auth=authFactory({

    enabled:true,

    secretHex:env.PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX,

    resolveTrustedIngress:async()=>({verified:false}),

    upstreamFetch:async(input,init={})=>{

     const url=new URL(input);

     if(url.origin!==API||
        url.pathname!=="/owner/auth/session"||
        url.search||url.hash||
        url.username||url.password||
        init.method!=="GET")
      throw Error("PHOTO_SESSION_ROUTE_DENIED");

     return upstreamFetch(url.href,{
      ...init,
      redirect:"manual",
      credentials:"omit",
      cache:"no-store"
     });
    }
   });

   const session=await auth.verifySession(token);

   if(session?.success!==true||
      session.status!=="OWNER_SESSION_VALID"||
      session.role!=="OWNER")
    return null;

   return {
    success:true,
    status:"OWNER_SESSION_VALID",
    role:"OWNER",
    ownerId:session.ownerId,
    businessId:session.businessId,
    branchId:session.branchId,
    databaseNow:session.databaseNow,
    expiresAt:session.expiresAt
   };
  },

  async authorizeMediaRead(input,env){

   if(!SHA.test(env.PAISARULE_PRIVATE_PHOTO_READ_SECRET||""))
    return null;

   const protocol=protocolFactory({
    secretHex:env.PAISARULE_PRIVATE_PHOTO_READ_SECRET,
    cryptoProvider:globalThis.crypto
   });

   const signed=await protocol.sign(
    input.authorization,
    {
     binding:input.binding,
     scope:input.scope,
     mediaId:input.mediaId
    }
   );

   if(ROUTE!=="/internal/customer-photo/authorize")
    throw Error("PHOTO_AUTHORIZATION_ROUTE_CHANGED");

   const response=await upstreamFetch(API+ROUTE,{
    method:"POST",
    headers:signed.headers,
    body:signed.body,
    redirect:"manual",
    credentials:"omit",
    cache:"no-store",
    signal:AbortSignal.timeout(10000)
   });

   if(response.status!==200||
      response.redirected||
      !/^application\/json(?:;|$)/i.test(
       response.headers.get("content-type")||""
      ))
    return null;

   return JSON.parse(
    new TextDecoder().decode(
     await readBounded(response.body,4096)
    )
   );
  }
 });
}
