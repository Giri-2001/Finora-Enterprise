import { signCustomerWrite } from "../../paisarule-registration-worker/paisaruleCustomerWriteSigner.D521.mjs";

const HOST="https://native-api.paisarule.com";
const API="https://api.paisarule.com";
const PREFIX="/native/v1";
const BASE="/owner/storage/customers/";
const HEX=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const limits=new Map([
 ["save",1024],
 ["update",1024],
 ["draft/patch",4096],
 ["draft/recover",1024],
 ["draft/discover",1024],
 ["draft/cancel",1024],
 ["draft/edit/start",1024],
 ["draft/edit/recover",1024],
 ["draft/edit/discover",1024]
].map(([p,n])=>[PREFIX+BASE+p,n]));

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

export function createNativeCustomerWriteGateway({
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
     env.PAISARULE_NATIVE_CUSTOMER_WRITE_RELEASE_APPROVED!=="1")
   return deny(503,"CUSTOMER_WRITE_DISABLED");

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
   if(h.startsWith("x-pr-write-"))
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

  const secret=env.PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET;

  if(typeof secret!=="string"||!HEX.test(secret))
   return deny(503,"CUSTOMER_STORAGE_UNAVAILABLE");

  const max=limits.get(u.pathname);
  const declared=request.headers.get("content-length");

  if(declared!==null&&
     (!/^\d+$/.test(declared)||Number(declared)>max))
   return deny(413,"BODY_LIMIT_EXCEEDED");

  const controller=new AbortController();
  const signal=controller.signal;

  let timer,forwarded=false;

  const deadline=new Promise((_,reject)=>{
   timer=setTimeout(()=>{
    controller.abort();
    reject(Error("TIMEOUT"));
   },15000);
  });

  try{

   return await Promise.race([
    deadline,

    (async()=>{

     let body;

     try{
      body=await bounded(request.body,max,signal);
      objectJson(body);
     }catch(e){
      return deny(
       e.message==="LIMIT"?413:400,
       "INVALID_BODY"
      );
     }

     if(signal.aborted)
      return deny(503,"CUSTOMER_STORAGE_UNAVAILABLE");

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

     const headers=await signCustomerWrite({
      secretHex:secret,
      authorization:auth,
      rawBody:body,
      route
     });

     if(signal.aborted)
      return deny(503,"CUSTOMER_STORAGE_UNAVAILABLE");

     forwarded=true;

     const response=await fetchUpstream(API+route,{
      method:"POST",
      headers,
      body,
      redirect:"manual",
      signal
     });

     if(![200,400,401,403,404,409,413,503].includes(
      response.status
     )||!jsonType(response.headers)){

      if(response.body)
       void response.body.cancel().catch(()=>{});

      return deny(503,"RECONCILIATION_REQUIRED");
     }

     const data=objectJson(
      await bounded(response.body,131072,signal)
     );

     return reply(response.status,data);

    })()
   ]);

  }catch{

   return deny(
    503,
    forwarded
     ?"RECONCILIATION_REQUIRED"
     :"CUSTOMER_STORAGE_UNAVAILABLE"
   );

  }finally{
   clearTimeout(timer);
  }
 };
}