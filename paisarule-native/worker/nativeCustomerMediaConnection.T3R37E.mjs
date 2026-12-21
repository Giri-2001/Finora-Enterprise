import {
 createNativeWorkerAuth
} from "./nativeWorkerAuth.R130.mjs";

import {
 createSignedMediaRequest
} from "../../paisarule-registration-worker/paisaruleSignedMediaRequest.D521.mjs";

const HOST="https://native-api.paisarule.com";
const API="https://api.paisarule.com";
const SESSION=API+"/owner/auth/session";

const PREFIX="/owner/storage/customers/media/";
const NATIVE="/native/v1";

const ROUTES=new Set([
 "start","status","part","finish","replace"
].map(x=>NATIVE+PREFIX+x));

const SHA=/^[a-f0-9]{64}$/;

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const PART_BYTES=5242880;
const RESPONSE_BYTES=8*1024*1024;

const PART_HEADERS=[
 "x-paisarule-media-id",
 "x-paisarule-draft-id",
 "x-paisarule-media-part-number",
 "x-paisarule-part-sha256"
];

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

const deny=(status,error)=>reply(status,{error});

async function digest(bytes){

 return Array.from(
  new Uint8Array(
   await crypto.subtle.digest("SHA-256",bytes)
  ),
  x=>x.toString(16).padStart(2,"0")
 ).join("");
}

function validIp(v){

 if(!v||v.length>45||v.trim()!==v||v.includes(","))
  return false;

 if(v.includes(":")){

  if(!/^[0-9a-f:.]+$/i.test(v))return false;

  try{
   new URL("http://["+v+"]/");
   return true;
  }catch{return false;}
 }

 const parts=v.split(".");

 return parts.length===4&&parts.every(
  x=>/^(0|[1-9][0-9]{0,2})$/.test(x)&&Number(x)<=255
 );
}

async function readBounded(stream,max,signal){

 if(!stream)throw Error("EMPTY_BODY");

 const reader=stream.getReader();
 const chunks=[];
 let size=0;

 const abort=()=>{
  void reader.cancel().catch(()=>{});
 };

 signal.addEventListener("abort",abort,{once:true});

 try{

  for(;;){

   if(signal.aborted)throw Error("ABORTED");

   const {done,value}=await reader.read();

   if(signal.aborted)throw Error("ABORTED");

   if(done)break;

   size+=value.byteLength;

   if(size>max)throw Error("BODY_LIMIT");

   chunks.push(value);
  }

  if(!size)throw Error("EMPTY_BODY");

  const result=new Uint8Array(size);

  let offset=0;

  for(const chunk of chunks){
   result.set(chunk,offset);
   offset+=chunk.byteLength;
  }

  return result;

 }finally{

  signal.removeEventListener("abort",abort);

  void reader.cancel().catch(()=>{});

  reader.releaseLock();
 }
}

function parseObject(bytes){

 const data=JSON.parse(
  new TextDecoder("utf-8",{fatal:true}).decode(bytes)
 );

 if(!data||typeof data!=="object"||Array.isArray(data))
  throw Error("INVALID_JSON");

 return data;
}

function sameScope(a,b){

 return !!a&&!!b&&
  a.ownerId===b.ownerId&&
  a.businessId===b.businessId&&
  a.branchId===b.branchId;
}

export function createNativeCustomerMediaConnection({

 existingFetch,

 upstreamFetch=(input,init)=>
  globalThis.fetch(input,init)

}={}){

 if(typeof existingFetch!=="function"||
    typeof upstreamFetch!=="function")
  throw Error("NATIVE_MEDIA_DEPENDENCIES_REQUIRED");

 return async function handle(request,env={},ctx){

  const url=new URL(request.url);

  if(!ROUTES.has(url.pathname))
   return existingFetch(request,env,ctx);

  if(env.PAISARULE_NATIVE_ENABLED!=="1"||
     env.PAISARULE_NATIVE_CUSTOMER_WRITE_RELEASE_APPROVED!=="1"||
     env.PAISARULE_NATIVE_CUSTOMER_MEDIA_RELEASE_APPROVED!=="1")
   return deny(403,"MEDIA_RELEASE_DISABLED");

  if(url.origin!==HOST||url.username||url.password||
     url.search||url.hash)
   return deny(400,"INVALID_REQUEST");

  if(request.method!=="POST")
   return deny(405,"METHOD_NOT_ALLOWED");

  for(const h of [
   "cookie","origin","referer","sec-fetch-site","cf-worker",
   "content-encoding","transfer-encoding"
  ]){
   if(request.headers.has(h))
    return deny(403,"MEDIA_REQUEST_DENIED");
  }

  for(const h of request.headers.keys()){
   if(h.startsWith("x-paisarule-signed-")||
      h.startsWith("x-pr-write-"))
    return deny(403,"MEDIA_SIGNATURE_DENIED");
  }

  if(!request.cf||
     !/^[A-Z]{3}$/.test(request.cf.colo||"")||
     !validIp(request.headers.get("CF-Connecting-IP")))
   return deny(403,"UNVERIFIED_INGRESS");

  const authorization=request.headers.get("authorization")||"";

  const token=/^Bearer ([a-f0-9]{64})$/.exec(
   authorization
  )?.[1];

  if(!token)
   return deny(401,"MEDIA_AUTH_REQUIRED");

  const binding=await digest(
   new TextEncoder().encode(
    "PAISARULE_NATIVE_BINDING_V1:"+token
   )
  );

  if(request.headers.get(
   "X-Paisarule-Session-Binding"
  )!==binding)
   return deny(401,"MEDIA_SESSION_BINDING_REQUIRED");

  const mediaSecret=env.PAISARULE_CUSTOMER_MEDIA_GATEWAY_SECRET;

  const authSecret=env.PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX;

  if(typeof mediaSecret!=="string"||
     !SHA.test(mediaSecret)||
     typeof authSecret!=="string"||
     !/^[a-f0-9]{64}$/i.test(authSecret))
   return deny(503,"MEDIA_STORAGE_UNAVAILABLE");

  const route=url.pathname.slice(NATIVE.length);

  const isPart=route===PREFIX+"part";

  const type=(request.headers.get("content-type")||"")
   .split(";")[0].trim().toLowerCase();

  if(type!==(isPart
   ?"application/octet-stream"
   :"application/json"))
   return deny(415,"INVALID_MEDIA_CONTENT_TYPE");

  const max=isPart?PART_BYTES:4096;

  const declared=request.headers.get("content-length");

  if(declared!==null&&(
   !/^\d+$/.test(declared)||
   Number(declared)<1||
   Number(declared)>max
  ))return deny(413,"MEDIA_REQUEST_SIZE_INVALID");

  let part=null;

  if(isPart){

   const raw=request.headers.get(PART_HEADERS[2]);

   part={
    mediaId:request.headers.get(PART_HEADERS[0]),
    draftId:request.headers.get(PART_HEADERS[1]),
    partNumber:Number(raw),
    sha256:request.headers.get(PART_HEADERS[3])
   };

   if(!UUID.test(part.mediaId||"")||
      !UUID.test(part.draftId||"")||
      !/^[1-9][0-9]{0,4}$/.test(raw||"")||
      part.partNumber>10000||
      !SHA.test(part.sha256||""))
    return deny(400,"INVALID_MEDIA_PART_METADATA");

  }else{

   if(PART_HEADERS.some(h=>request.headers.has(h)))
    return deny(400,"UNEXPECTED_MEDIA_PART_METADATA");
  }

  const controller=new AbortController();
  const signal=controller.signal;

  let timer;
  let forwarded=false;

  const deadline=new Promise((_,reject)=>{

   timer=setTimeout(()=>{
    controller.abort();
    reject(Error("MEDIA_TIMEOUT"));
   },150000);
  });

  try{

   return await Promise.race([

    deadline,

    (async()=>{

     const auth=createNativeWorkerAuth({

      enabled:true,
      secretHex:authSecret,

      resolveTrustedIngress:async()=>{
       throw Error("VERIFY_ONLY");
      },

      upstreamFetch:async(input,init)=>{

       if(new URL(input).href!==SESSION||
          init?.method!=="GET"||
          new Headers(init.headers).get(
           "authorization"
          )!==authorization||
          signal.aborted)
        throw Error("SESSION_ROUTE_DENIED");

       return upstreamFetch(SESSION,{
        ...init,
        signal,
        redirect:"manual",
        credentials:"omit",
        cache:"no-store"
       });
      }
     });

     async function verifySession(){

      if(signal.aborted)
       throw Error("SESSION_ABORTED");

      const s=await auth.verifySession(token);

      if(s?.success!==true){

       if([
        "SESSION_INVALID",
        "SESSION_REQUIRED"
       ].includes(s?.status))return null;

       throw Error("SESSION_UNAVAILABLE");
      }

      if(s.status!=="OWNER_SESSION_VALID"||
         s.role!=="OWNER"||
         ![s.ownerId,s.businessId,s.branchId].every(
          x=>typeof x==="string"&&UUID.test(x)
         ))return null;

      const now=Date.parse(s.databaseNow||"");
      const expiry=Date.parse(s.expiresAt||"");

      if(!Number.isFinite(now)||
         !Number.isFinite(expiry)||
         expiry<=now)return null;

      return s;
     }

     const initial=await verifySession();

     if(!initial)
      return deny(401,"MEDIA_AUTH_REQUIRED");

     let body;

     try{

      body=await readBounded(
       request.body,max,signal
      );

      if(declared!==null&&
         Number(declared)!==body.byteLength)
       return deny(400,"MEDIA_BODY_LENGTH_MISMATCH");

      if(!isPart)parseObject(body);

     }catch(e){

      return deny(
       e.message==="BODY_LIMIT"?413:400,
       "INVALID_MEDIA_BODY"
      );
     }

     const bodySha256=await digest(body);

     if(part&&bodySha256!==part.sha256)
      return deny(400,"ORIGINAL_PART_SHA256_MISMATCH");

     const verified=await verifySession();

     if(!sameScope(initial,verified))
      return deny(401,"MEDIA_AUTH_REQUIRED");

     const signer=createSignedMediaRequest({
      secretHex:mediaSecret
     });

     const signed={
      method:"POST",
      route,
      authorization,
      timestamp:Date.now(),
      nonce:crypto.randomUUID(),
      bodySha256,
      part
     };

     const signature=await signer.sign(signed);

     const headers=new Headers({
      "content-type":type,
      authorization,
      "x-paisarule-signed-timestamp":
       String(signed.timestamp),
      "x-paisarule-signed-nonce":
       signed.nonce,
      "x-paisarule-signed-body-sha256":
       bodySha256,
      "x-paisarule-signed-signature":
       signature
     });

     if(part){

      headers.set(PART_HEADERS[0],part.mediaId);

      headers.set(PART_HEADERS[1],part.draftId);

      headers.set(
       PART_HEADERS[2],
       String(part.partNumber)
      );

      headers.set(PART_HEADERS[3],part.sha256);
     }

     if(signal.aborted)
      throw Error("MEDIA_ABORTED");

     forwarded=true;

     const result=await upstreamFetch(API+route,{
      method:"POST",
      headers,
      body,
      signal,
      redirect:"manual",
      credentials:"omit",
      cache:"no-store"
     });

     if(result.redirected||
        (result.status>=300&&result.status<400)||
        !/^application\/json(?:;|$)/i.test(
         result.headers.get("content-type")||""
        )){

      if(result.body)
       void result.body.cancel().catch(()=>{});

      return deny(503,"MEDIA_RECONCILIATION_REQUIRED");
     }

     const data=parseObject(
      await readBounded(
       result.body,
       RESPONSE_BYTES,
       signal
      )
     );

     return reply(result.status,data);

    })()
   ]);

  }catch{

   return deny(
    503,
    forwarded
     ?"MEDIA_RECONCILIATION_REQUIRED"
     :"MEDIA_STORAGE_UNAVAILABLE"
   );

  }finally{

   clearTimeout(timer);
  }
 };
}