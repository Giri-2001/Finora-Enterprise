// TASK3 R17: native-only adapter; deliberately not mounted.
import { createPrivateCustomerPhoto } from "../../paisarule-registration-worker/paisarulePrivateCustomerPhoto.D521.mjs";

const HOST="https://native-api.paisarule.com";
const PATH="/owner/storage/customers/media/original/";
const PREFIX="/native/v1"+PATH;

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const SHA=/^[a-f0-9]{64}$/;

const deny=(status)=>new Response(
 '{"error":"PRIVATE_PHOTO_UNAVAILABLE"}',
 {status,headers:{
  "Content-Type":"application/json",
  "Cache-Control":"private, no-store",
  "X-Content-Type-Options":"nosniff",
  "Vary":"Authorization"
 }}
);

function ip(value) {
 if(!value||value.length>45||value.trim()!==value||value.includes(","))return false;
 if(value.includes(":")){
  if(!/^[a-f0-9:.]+$/i.test(value))return false;
  try{new URL("http://["+value+"]/");return true;}
  catch{return false;}
 }
 const p=value.split(".");
 return p.length===4&&p.every(
  x=>/^(0|[1-9][0-9]{0,2})$/.test(x)&&Number(x)<=255
 );
}

async function nativeBinding(token) {
 return Array.from(
  new Uint8Array(await crypto.subtle.digest(
   "SHA-256",
   new TextEncoder().encode("PAISARULE_NATIVE_BINDING_V1:"+token)
  )),
  x=>x.toString(16).padStart(2,"0")
 ).join("");
}

export function createNativeCustomerPhotoGateway({
 existingFetch,
 verifyNativeSession,
 authorizeMediaRead
}={}) {

 if(![existingFetch,verifyNativeSession,authorizeMediaRead].every(
  x=>typeof x==="function"
 ))throw Error("NATIVE_PHOTO_DEPENDENCIES_REQUIRED");

 return async function handle(request,env={},ctx) {

  const u=new URL(request.url);

  if(!u.pathname.startsWith(PREFIX))
   return existingFetch(request,env,ctx);

  if(env.PAISARULE_NATIVE_ENABLED!=="1"||
     env.PAISARULE_NATIVE_CUSTOMER_PHOTO_RELEASE_APPROVED!=="1")
   return deny(503);

  if(u.origin!==HOST||u.username||u.password||
     u.search||u.hash||!UUID.test(u.pathname.slice(PREFIX.length)))
   return deny(400);

  if(request.method!=="GET")return deny(405);

  if(request.body!==null||
     (request.headers.has("content-length")&&
      request.headers.get("content-length")!=="0"))
   return deny(400);

  for(const h of [
   "cookie","origin","referer","sec-fetch-site","range",
   "cf-worker","transfer-encoding","content-encoding"
  ])if(request.headers.has(h))return deny(403);

  if(!request.cf||
     !/^[A-Z]{3}$/.test(request.cf.colo||"")||
     !ip(request.headers.get("CF-Connecting-IP")))
   return deny(403);

  const auth=request.headers.get("authorization")||"";
  const match=/^Bearer ([a-f0-9]{64})$/.exec(auth);

  const binding=
   request.headers.get("X-Paisarule-Session-Binding")||"";

  if(!match||!SHA.test(binding)||
     await nativeBinding(match[1])!==binding)
   return deny(401);

  if(!env.PAISARULE_CUSTOMER_MEDIA)return deny(503);

  try {

   const photo=createPrivateCustomerPhoto({

    releaseApproved:true,
    bucket:env.PAISARULE_CUSTOMER_MEDIA,

    async readSession({token,binding:protocolBinding}){

     if(token!==match[1]||!SHA.test(protocolBinding))
      return null;

     const session=await verifyNativeSession({
      authorization:auth,request,env,ctx
     });

     if(!session||session.success!==true||
        session.status!=="OWNER_SESSION_VALID"||
        session.role!=="OWNER"||
        (session.binding!==undefined&&session.binding!==binding))
      return null;

     return {...session,binding:protocolBinding};
    },

    async authorizeMediaRead(input){

     if(input.authorization!==auth)return null;

     return authorizeMediaRead(input,env,ctx);
    }
   });

   // Internal invocation only. No outbound browser request.
   const result=await photo(new Request(
    "https://paisarule.com"+PATH+u.pathname.slice(PREFIX.length),
    {headers:{Cookie:"__Host-paisarule_owner="+match[1]}}
   ));

   const headers=new Headers(result.headers);

   headers.set("Vary","Authorization");
   headers.set("Cache-Control","private, no-store, max-age=0");

   return new Response(result.body,{
    status:result.status,
    headers
   });

  }catch{return deny(503);}
 };
}
