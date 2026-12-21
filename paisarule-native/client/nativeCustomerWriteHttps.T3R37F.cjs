"use strict";

const {createHash}=require("node:crypto");

const BASE="https://native-api.paisarule.com/native/v1/owner/storage/customers/";

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const SHA=/^[a-f0-9]{64}$/;

const CUSTOMER=/^PAISA-CUS-(?!000000$)[0-9]{6}$/;

const PART_BYTES=5242880;

const ROUTES=new Map([
 ["save",["requestId","draftId","revision"]],
 ["update",["requestId","draftId","revision","customerId","customerRevision"]],
 ["draft/patch",["draftId","revision","currentStep","patch"]],
 ["draft/recover",["draftId"]],
 ["draft/discover",[]],
 ["draft/cancel",["draftId","revision"]],
 ["draft/edit/start",["draftId","customerId","customerRevision"]],
 ["draft/edit/recover",["draftId","customerId"]],
 ["draft/edit/discover",["customerId"]],
 ["media/start",["mediaId","draftId","originalBytes","originalSha256","partBytes"]],
 ["media/status",["mediaId","draftId"]],
 ["media/part",["mediaId","draftId","partNumber","sha256","bytes"]],
 ["media/finish",["mediaId","draftId"]],
 ["media/replace",["mediaId","draftId","revision","originalBytes","originalSha256"]]
]);

const PRIVATE=new Set([
 "authorization","bearer","token","sessiontoken",
 "accesstoken","refreshtoken","cookie","password",
 "secret","secrethex","signingsecret","apikey",
 "__proto__","constructor","prototype"
]);

const hash=x=>createHash("sha256").update(x).digest("hex");

function denied(error,httpStatus=503){

 return {
  httpStatus,
  body:{success:false,error}
 };
}

function plain(value){

 return !!value&&
  typeof value==="object"&&
  !Array.isArray(value)&&
  (
   Object.getPrototypeOf(value)===Object.prototype||
   Object.getPrototypeOf(value)===null
  );
}

function exactKeys(value,keys){

 return plain(value)&&
  Object.keys(value).sort().join(",")===
  [...keys].sort().join(",");
}

function hiddenField(value,bearer){

 const stack=[value];

 while(stack.length){

  const item=stack.pop();

  if(typeof item==="string"){

   if(bearer&&item.includes(bearer))return true;

   continue;
  }

  if(!item||typeof item!=="object")continue;

  for(const [key,child] of Object.entries(item)){

   const normalized=key.toLowerCase().replace(/[-_]/g,"");

   if(PRIVATE.has(key.toLowerCase())||
      PRIVATE.has(normalized))return true;

   stack.push(child);
  }
 }

 return false;
}

function validScope(s){

 return !!s&&
  [s.ownerId,s.businessId,s.branchId].every(
   x=>typeof x==="string"&&UUID.test(x)
  )&&
  typeof s.binding==="string"&&SHA.test(s.binding);
}

function sameScope(a,b){

 return validScope(a)&&validScope(b)&&
  a.ownerId===b.ownerId&&
  a.businessId===b.businessId&&
  a.branchId===b.branchId&&
  a.binding===b.binding;
}

function prepareCustomerWrite(operation,payload){

 if(!ROUTES.has(operation)||
    !exactKeys(payload,ROUTES.get(operation)))
  throw Error("INVALID_CUSTOMER_OPERATION");

 for(const key of ["requestId","draftId","mediaId"]){

  if(Object.hasOwn(payload,key)&&
     (typeof payload[key]!=="string"||
      !UUID.test(payload[key])))
   throw Error("INVALID_CUSTOMER_UUID");
 }

 if(Object.hasOwn(payload,"customerId")&&
    (typeof payload.customerId!=="string"||
     !CUSTOMER.test(payload.customerId)))
  throw Error("INVALID_CUSTOMER_ID");

 for(const key of ["revision","customerRevision"]){

  if(Object.hasOwn(payload,key)&&(
   !Number.isSafeInteger(payload[key])||
   payload[key]<(operation==="draft/patch"?0:1)
  ))throw Error("INVALID_CUSTOMER_REVISION");
 }

 const headers={
  "Content-Type":"application/json"
 };

 let body;

 if(operation==="draft/patch"){

  if(!Number.isInteger(payload.currentStep)||
     payload.currentStep<1||
     payload.currentStep>3||
     !plain(payload.patch)||
     !Object.keys(payload.patch).length)
   throw Error("INVALID_DRAFT_PATCH");

  const patch=JSON.stringify(payload.patch);

  if(Buffer.byteLength(patch,"utf8")>2048||
     /"(?:data:|blob:)/i.test(patch))
   throw Error("INVALID_DRAFT_PATCH");
 }

 if(Object.hasOwn(payload,"originalBytes")){

  if(!Number.isSafeInteger(payload.originalBytes)||
     payload.originalBytes<1||
     payload.originalBytes>PART_BYTES*10000||
     typeof payload.originalSha256!=="string"||
     !SHA.test(payload.originalSha256))
   throw Error("INVALID_ORIGINAL_MEDIA");
 }

 if(operation==="media/start"&&
    payload.partBytes!==PART_BYTES)
  throw Error("INVALID_MEDIA_PART_SIZE");

 if(operation==="media/part"){

  if(!Number.isSafeInteger(payload.partNumber)||
     payload.partNumber<1||
     payload.partNumber>10000||
     typeof payload.sha256!=="string"||
     !SHA.test(payload.sha256))
   throw Error("INVALID_MEDIA_PART");

  if(payload.bytes instanceof ArrayBuffer){

   body=Buffer.from(
    new Uint8Array(payload.bytes)
   );

  }else if(payload.bytes instanceof Uint8Array){

   body=Buffer.from(payload.bytes);

  }else{

   throw Error("ORIGINAL_BINARY_REQUIRED");
  }

  if(body.byteLength<1||
     body.byteLength>PART_BYTES||
     hash(body)!==payload.sha256)
   throw Error("INVALID_ORIGINAL_BINARY");

  headers["Content-Type"]="application/octet-stream";

  headers["X-Paisarule-Media-Id"]=payload.mediaId;

  headers["X-Paisarule-Draft-Id"]=payload.draftId;

  headers["X-Paisarule-Media-Part-Number"]=
   String(payload.partNumber);

  headers["X-Paisarule-Part-Sha256"]=payload.sha256;

 }else{

  const serialized=JSON.stringify(payload);

  const decoded=JSON.parse(serialized);

  if(!exactKeys(decoded,ROUTES.get(operation))||
     hiddenField(decoded))
   throw Error("INVALID_PRIVATE_FIELD");

  body=Buffer.from(serialized,"utf8");

  const limit=
   operation==="draft/patch"||
   operation.startsWith("media/")
    ?4096
    :1024;

  if(body.byteLength>limit)
   throw Error("CUSTOMER_REQUEST_TOO_LARGE");
 }

 return {headers,body};
}

async function readResponse(response,max,signal){

 if(!/^application\/json(?:;|$)/i.test(
    response.headers.get("content-type")||""
 )||!response.body)
  throw Error("INVALID_RESPONSE");

 const reader=response.body.getReader();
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

   if(size>max)throw Error("RESPONSE_LIMIT");

   chunks.push(Buffer.from(value));
  }

  const body=JSON.parse(
   new TextDecoder("utf-8",{fatal:true}).decode(
    Buffer.concat(chunks)
   )
  );

  if(!plain(body))throw Error("INVALID_RESPONSE");

  return body;

 }finally{

  signal.removeEventListener("abort",abort);

  void reader.cancel().catch(()=>{});

  reader.releaseLock();
 }
}

function createNativeCustomerWriteHttps({

 enabled=false,

 fetchImpl=globalThis.fetch

}={}){

 if(typeof enabled!=="boolean"||
    typeof fetchImpl!=="function")
  throw Error("INVALID_CONFIGURATION");

 async function execute(
  operation,payload,scope,bearer,currentScope
 ){

  if(!enabled)
   return denied("NATIVE_CUSTOMER_WRITE_DISABLED");

  if(typeof bearer!=="string"||
     !SHA.test(bearer)||
     !validScope(scope)||
     typeof currentScope!=="function")
   return denied("SESSION_REQUIRED",401);

  if(hash(
   "PAISARULE_NATIVE_BINDING_V1:"+bearer
  )!==scope.binding)
   return denied("SESSION_INVALID",401);

  const initial={
   ownerId:scope.ownerId,
   businessId:scope.businessId,
   branchId:scope.branchId,
   binding:scope.binding
  };

  let prepared;

  try{

   prepared=prepareCustomerWrite(operation,payload);

   if(!sameScope(initial,currentScope()))
    return denied("SESSION_INVALID",401);

  }catch{

   return denied("INVALID_CUSTOMER_OPERATION",400);
  }

  const media=operation.startsWith("media/");

  const uncertain=media
   ?"MEDIA_RECONCILIATION_REQUIRED"
   :"RECONCILIATION_REQUIRED";

  const signal=AbortSignal.timeout(
   media?180000:45000
  );

  try{

   const response=await fetchImpl(
    BASE+operation,
    {
     method:"POST",

     headers:{
      ...prepared.headers,
      Authorization:"Bearer "+bearer,

      "X-Paisarule-Session-Binding":
       initial.binding
     },

     body:prepared.body,
     signal,
     redirect:"manual",
     credentials:"omit",
     cache:"no-store"
    }
   );

   if(response.redirected||
      response.status<200||
      (response.status>=300&&response.status<400)||
      response.status>599){

    if(response.body)
     void response.body.cancel().catch(()=>{});

    return denied(uncertain);
   }

   const body=await readResponse(
    response,
    media?8*1024*1024:131072,
    signal
   );

   if(hiddenField(body,bearer)||
      !sameScope(initial,currentScope()))
    return denied(uncertain);

   return {
    httpStatus:response.status,
    body
   };

  }catch{

   return denied(uncertain);
  }
 }

 return Object.freeze({execute});
}

module.exports=Object.freeze({
 createNativeCustomerWriteHttps,
 prepareCustomerWrite
});