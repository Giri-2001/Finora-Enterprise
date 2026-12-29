import {discardNotificationResponse,checkpointNotificationResponse} from "../../paisarule-registration-worker/paisaruleNotificationResponseCleanup.T7.mjs";
import {withNotificationDeadline,readNotificationBounded} from "../../paisarule-registration-worker/paisaruleNotificationDeadline.T7.mjs";
import {independentNotificationSecret} from "../../paisarule-registration-worker/paisaruleNotificationSecret.T7.mjs";
import { validateNotificationResponse } from "../../paisarule-registration-worker/paisaruleNotificationResponseContract.T7.mjs";
import { signNotificationRequest } from "../../paisarule-registration-worker/paisaruleNotificationGatewaySigner.T7.mjs";

const HOST="https://native-api.paisarule.com";
const API="https://api.paisarule.com";
const PREFIX="/native/v1";

const HEX=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const limits=new Map([[PREFIX+"/owner/notifications/customer",8192]]);

function reply(status,data){
 return new Response(JSON.stringify(data),{
  status,
  headers:{
   "Content-Type":"application/json; charset=utf-8",
   "Cache-Control":"private, no-store",
   "Vary":"Authorization",
   "X-Content-Type-Options":"nosniff",
   "Referrer-Policy":"no-referrer"
  }
 });
}

const deny=(status,error)=>reply(status,{success:false,error});

function validIp(v){
 if(!v||v.length>45||v.trim()!==v||v.includes(","))return false;
 if(v.includes(":")){
  if(!/^[0-9a-f:.]+$/i.test(v))return false;
  try{
   new URL("http://["+v+"]/");
   return true;
  }catch{return false;}
 }
 const p=v.split(".");
 return p.length===4&&p.every(
  x=>/^(0|[1-9][0-9]{0,2})$/.test(x)&&Number(x)<=255
 );
}

async function bindingFor(token){
 const bytes=await crypto.subtle.digest(
  "SHA-256",
  new TextEncoder().encode("PAISARULE_NATIVE_BINDING_V1:"+token)
 );
 return Array.from(
  new Uint8Array(bytes),
  x=>x.toString(16).padStart(2,"0")
 ).join("");
}

function jsonType(headers){
 return (headers.get("content-type")||"")
  .split(";")[0].trim().toLowerCase()==="application/json";
}

async function bounded(stream,max,signal){
 if(!stream)throw Error("EMPTY");

 const reader=stream.getReader(),chunks=[];
 let size=0;

 const abort=()=>{void reader.cancel().catch(()=>{});};

 signal.addEventListener("abort",abort,{once:true});

 try{
  for(;;){
   if(signal.aborted)throw Error("ABORT");

   const {done,value}=await reader.read();

   if(signal.aborted)throw Error("ABORT");
   if(done)break;

   size+=value.byteLength;

   if(size>max)throw Error("LIMIT");

   chunks.push(value);
  }

  if(!size)throw Error("EMPTY");

  const result=new Uint8Array(size);
  let offset=0;

  for(const c of chunks){
   result.set(c,offset);
   offset+=c.byteLength;
  }

  return result;

 }finally{
  signal.removeEventListener("abort",abort);
  void reader.cancel().catch(()=>{});
  reader.releaseLock();
 }
}

function objectJson(bytes){
 const data=JSON.parse(
  new TextDecoder("utf-8",{fatal:true}).decode(bytes)
 );

 if(!data||typeof data!=="object"||Array.isArray(data))
  throw Error("SHAPE");

 return data;
}

export function createNativeNotificationGateway({
 existingFetch,
 verifyNativeSession,
 fetchUpstream
}={}){

 if(![existingFetch,verifyNativeSession,fetchUpstream].every(
  x=>typeof x==="function"
 ))throw Error("NATIVE_WRITE_DEPENDENCIES_REQUIRED");

 return async function handle(request,env={},ctx){

  const u=new URL(request.url);

  if(!limits.has(u.pathname))
   return existingFetch(request,env,ctx);

  if(env.PAISARULE_NATIVE_ENABLED!=="1"||
     env.PAISARULE_NOTIFICATION_RELEASE_APPROVED!=="1")
   return deny(503,"NOTIFICATION_DISABLED");

  if(u.origin!==HOST||u.username||u.password||u.search||u.hash)
   return deny(400,"INVALID_REQUEST");

  if(request.method!=="POST")
   return deny(405,"METHOD_NOT_ALLOWED");

  for(const h of [
   "cookie","origin","referer","sec-fetch-site","cf-worker",
   "content-encoding","transfer-encoding"
  ]){
   if(request.headers.has(h))
    return deny(403,"REQUEST_NOT_AUTHORIZED");
  }

  for(const h of request.headers.keys()){
   if(h.startsWith("x-pr-write-")||h.startsWith("x-paisarule-notification-"))
    return deny(403,"REQUEST_NOT_AUTHORIZED");
  }

  if(!request.cf||
     !/^[A-Z]{3}$/.test(request.cf.colo||"")||
     !validIp(request.headers.get("CF-Connecting-IP")))
   return deny(403,"UNVERIFIED_INGRESS");

  if(!jsonType(request.headers))
   return deny(400,"INVALID_REQUEST");

  const auth=request.headers.get("authorization")||"";
  const token=/^Bearer ([a-f0-9]{64})$/.exec(auth);

  const binding=request.headers.get(
   "X-Paisarule-Session-Binding"
  )||"";

  if(!token||!HEX.test(binding)||
     await bindingFor(token[1])!==binding)
   return deny(401,"SESSION_REQUIRED");

  if(!independentNotificationSecret(env)) return deny(503,"NOTIFICATION_UNAVAILABLE");
const secret=env.PAISARULE_NOTIFICATION_GATEWAY_SECRET;

  if(typeof secret!=="string"||!HEX.test(secret))
   return deny(503,"NOTIFICATION_UNAVAILABLE");

  const max=limits.get(u.pathname);
  const declared=request.headers.get("content-length");

  if(declared!==null&&
     (!/^\d+$/.test(declared)||Number(declared)>max))
   return deny(413,"BODY_LIMIT_EXCEEDED");

  let forwarded=false;
try{
    return await withNotificationDeadline(async deadlineContext=>{
        const signal=deadlineContext.signal;
        deadlineContext.checkpoint();


     let body, notificationRequest;

     try{
      body=await readNotificationBounded(request.body,max,deadlineContext);
       if(declared!==null&&body.byteLength!==Number(declared)){
        return deny(400,"BODY_LENGTH_MISMATCH");
       }
      notificationRequest=objectJson(body);
     }catch(e){
    deadlineContext.checkpoint();

    if(e?.message==="NOTIFICATION_DEADLINE_EXCEEDED"){
        throw e;
    }

    return deny(
        e?.message==="BODY_LIMIT_EXCEEDED"?413:400,
        "INVALID_BODY"
    );
}

     if(signal.aborted)
      return deny(503,"NOTIFICATION_UNAVAILABLE");

     deadlineContext.checkpoint();
const session=await verifyNativeSession({
      authorization:auth,
      request,
      env,
      ctx,
      signal
     });

     if(session?.success!==true||
        session.status!=="OWNER_SESSION_VALID"||
        session.role!=="OWNER"||
        session.binding!==binding||
        ![
         session.ownerId,
         session.businessId,
         session.branchId
        ].every(x=>typeof x==="string"&&UUID.test(x)))
      return deny(401,"SESSION_INVALID");

     const route=u.pathname.slice(PREFIX.length);

     deadlineContext.checkpoint();
const signed=await signNotificationRequest({
       secretHex:secret,
       authorization:auth,
       raw:body
      });
      const headers=signed.headers;
      body=signed.body;

     if(signal.aborted)
      return deny(503,"NOTIFICATION_UNAVAILABLE");

     deadlineContext.checkpoint();
forwarded=true;

     const response=await fetchUpstream(API+route,{
      method:"POST",
      headers,
      body,
      redirect:"manual",
      signal
     });

     checkpointNotificationResponse(response,deadlineContext);

      if(response.redirected===true){
       discardNotificationResponse(response);
       throw Error("NOTIFICATION_REDIRECT_DENIED");
      }
if(![200,400,401,403,404,409,413,503].includes(response.status)||!jsonType(response.headers)){

      discardNotificationResponse(response);

      return deny(503,"RECONCILIATION_REQUIRED");
     }

     const data=objectJson(
      await readNotificationBounded(response.body,131072,deadlineContext)
     );

     deadlineContext.checkpoint();
return reply(response.status,validateNotificationResponse(notificationRequest,response.status,data));

    
    });
}catch{
    return deny(
        503,
        forwarded
            ?"RECONCILIATION_REQUIRED"
            :"NOTIFICATION_UNAVAILABLE"
    );
}
 };
}