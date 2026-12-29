"use strict";

const {createHash}=require("node:crypto");

const BASE=
 "https://native-api.paisarule.com/native/v1/owner/storage/loans/draft/";

const COLLECTION_BASE =
 "https://native-api.paisarule.com/native/v1/owner/storage/collections/";

const COLLECTION_OPERATIONS = Object.freeze([
 "collection-list",
 "collection-quote",
 "collection-save",
 "collection-recover"
]);

function collectionOperation(operation) {
 return COLLECTION_OPERATIONS.includes(operation);
}

function nativeOperationUrl(operation) {
 if(operation==="notification-customer"){
  return "https://native-api.paisarule.com/native/v1/owner/notifications/customer";
 }
 return collectionOperation(operation)
  ? COLLECTION_BASE + operation.slice("collection-".length)
  : BASE + operation;
}

const SHA=/^[a-f0-9]{64}$/;

const UUID=
 /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const MAX_REQUEST_BYTES=2101248;

const MAX_RESPONSE_BYTES=2162688;
const MAX_DOCUMENT_BYTES=11206656;

if(!Number.isSafeInteger(MAX_REQUEST_BYTES)){
 throw Error("INVALID_ORIGINAL_REQUEST_LIMIT");
}

if(MAX_REQUEST_BYTES<1){
 throw Error("INVALID_ORIGINAL_REQUEST_LIMIT");
}

if(MAX_REQUEST_BYTES>MAX_DOCUMENT_BYTES){
 throw Error("INVALID_ORIGINAL_REQUEST_LIMIT");
}

const OPERATIONS=Object.freeze([
 "notification-customer",
 "commit",
 "confirmations",
 "create",
 "details",
 "document-download",
 "document-preview",
 "document-recovery",
 "document-remove",
 "document-upload",
 "get",
 "history",
 "list",
 "portfolio",
 "recover",
 "reject",
 "rejected",
 "save"
]);

const STATUSES=new Set([
 200,201,400,401,403,404,409,413,503
]);

const PRIVATE_KEYS=new Set([
 "authorization",
 "bearer",
 "token",
 "sessiontoken",
 "accesstoken",
 "refreshtoken",
 "cookie",
 "password"
]);

function hash(value){

 return createHash("sha256")
  .update(value)
  .digest("hex");
}

function plain(value){

 if(!value)return false;

 if(typeof value!=="object")return false;

 if(Array.isArray(value))return false;

 return true;
}

function validScope(scope){

 if(!plain(scope))return false;

 for(const key of [
  "ownerId",
  "businessId",
  "branchId"
 ]){
  if(typeof scope[key]!=="string")return false;
  if(!UUID.test(scope[key]))return false;
 }

 if(typeof scope.binding!=="string")return false;

 return SHA.test(scope.binding);
}

function sameScope(a,b){

 if(!validScope(a))return false;
 if(!validScope(b))return false;

 return [
  "ownerId",
  "businessId",
  "branchId",
  "binding"
 ].every(key=>a[key]===b[key]);
}

function hiddenField(value,bearer){

 const stack=[value];

 while(stack.length){

  const item=stack.pop();

  if(typeof item==="string"){
   if(bearer){
    if(item.includes(bearer))return true;
   }
   continue;
  }

  if(!item)continue;
  if(typeof item!=="object")continue;

  if(Array.isArray(item)){
   for(const child of item)stack.push(child);
   continue;
  }

  for(const [key,child] of Object.entries(item)){

   const normalized=key
    .toLowerCase()
    .replace(/[-_]/g,"");

   if(PRIVATE_KEYS.has(normalized))return true;

   stack.push(child);
  }
 }

 return false;
}

function denied(error,httpStatus=503){

 return {
  httpStatus,
  body:{
   success:false,
   error
  }
 };
}

function requestLimit(operation){

 if(operation==="notification-customer")return 8192;

 if(collectionOperation(operation))return 32768;

 if(operation==="create")return MAX_REQUEST_BYTES;
 if(operation==="save")return MAX_REQUEST_BYTES;
 if(operation==="reject")return 8192;

 if(operation==="document-upload"){
  return MAX_DOCUMENT_BYTES;
 }

 return 1024;
}

function responseLimit(operation){

 if(operation==="notification-customer")return 131072;

 if([
  "document-download",
  "document-preview"
 ].includes(operation)){
  return MAX_DOCUMENT_BYTES;
 }

 return MAX_RESPONSE_BYTES;
}

function prepareLoanRequest(
 operation,
 rawBody,
 bearer
){

 if(!OPERATIONS.includes(operation) && !collectionOperation(operation)){
  throw Error("LOAN_ROUTE_DENIED");
 }

 if(typeof rawBody!=="string"){
  throw Error("INVALID_LOAN_BODY");
 }

 const size=Buffer.byteLength(
  rawBody,
  "utf8"
 );

 if(size<1){
  throw Error("INVALID_LOAN_BODY");
 }

 if(size>requestLimit(operation)){
  throw Error("LOAN_REQUEST_LIMIT");
 }

 const parsed=JSON.parse(rawBody);

 if(!plain(parsed)){
  throw Error("INVALID_LOAN_BODY");
 }

 if(hiddenField(parsed,bearer)){
  throw Error("PRIVATE_FIELD_DENIED");
 }

 return Object.freeze({
  body:rawBody,
  size,
  sha256:hash(rawBody)
 });
}

async function readResponse(
 response,
 limit,
 signal
){

 const type=response.headers.get(
  "content-type"
 )??"";

 if(type.split(";")[0].trim().toLowerCase()
  !=="application/json"){
  throw Error("INVALID_RESPONSE_TYPE");
 }

 if(!response.body){
  throw Error("INVALID_RESPONSE_BODY");
 }

 const reader=response.body.getReader();

 let size=0;
 const chunks=[];

 const abort=()=>{
  void reader.cancel().catch(()=>{});
 };

 signal.addEventListener(
  "abort",
  abort,
  {once:true}
 );

 try{

  while(true){

   if(signal.aborted)throw Error("ABORTED");

   const {done,value}=await reader.read();

   if(signal.aborted)throw Error("ABORTED");

   if(done)break;

   size+=value.byteLength;

   if(size>limit){
    throw Error("LOAN_RESPONSE_LIMIT");
   }

   chunks.push(Buffer.from(value));
  }

  const data=JSON.parse(
   new TextDecoder(
    "utf-8",
    {fatal:true}
   ).decode(Buffer.concat(chunks))
  );

  if(!plain(data)){
   throw Error("INVALID_RESPONSE_BODY");
  }

  return data;

 }finally{

  signal.removeEventListener("abort",abort);

  void reader.cancel().catch(()=>{});

  reader.releaseLock();
 }
}

function createNativeLoanHttps({
 enabled=false,
 fetchImpl=globalThis.fetch
}={}){

 if(typeof enabled!=="boolean"){
  throw Error("INVALID_CONFIGURATION");
 }

 if(typeof fetchImpl!=="function"){
  throw Error("INVALID_CONFIGURATION");
 }

 async function execute(
  operation,
  rawBody,
  scope,
  bearer,
  currentScope
 ){

  if(!enabled){
   return denied("NATIVE_LOAN_DISABLED");
  }

  if(typeof bearer!=="string"){
   return denied("SESSION_REQUIRED",401);
  }

  if(!SHA.test(bearer)){
   return denied("SESSION_REQUIRED",401);
  }

  if(!validScope(scope)){
   return denied("SESSION_REQUIRED",401);
  }

  if(typeof currentScope!=="function"){
   return denied("SESSION_REQUIRED",401);
  }

  if(hash(
   "PAISARULE_NATIVE_BINDING_V1:"+bearer
  )!==scope.binding){
   return denied("SESSION_INVALID",401);
  }

  const initial=Object.freeze({
   ownerId:scope.ownerId,
   businessId:scope.businessId,
   branchId:scope.branchId,
   binding:scope.binding
  });

  let prepared;

  try{

   prepared=prepareLoanRequest(
    operation,
    rawBody,
    bearer
   );

   if(!sameScope(initial,currentScope())){
    return denied("SESSION_INVALID",401);
   }

  }catch{

   return denied(
    "INVALID_LOAN_REQUEST",
    400
   );
  }

  const documentOperation=
   operation.startsWith("document-");

  const signal=AbortSignal.timeout(
   documentOperation?180000:45000
  );

  try{

   const response=await (
    fetchImpl===globalThis.fetch
      ? require("./nativeLoanDirectHttps.T4R11F.cjs").nativeDirectLoanFetch
      : fetchImpl
   )(
    nativeOperationUrl(operation),
    {
     method:"POST",
     headers:{
      "Content-Type":"application/json",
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

   if(response.redirected){
    if(response.body){
     void response.body.cancel().catch(()=>{});
    }
    return denied(
     "LOAN_DRAFT_RECONCILIATION_REQUIRED"
    );
   }

   if(!STATUSES.has(response.status)){
    if(response.body){
     void response.body.cancel().catch(()=>{});
    }
    return denied(
     "LOAN_DRAFT_RECONCILIATION_REQUIRED"
    );
   }

   const body=await readResponse(
    response,
    responseLimit(operation),
    signal
   );

   if(hiddenField(body,bearer)){
    return denied(
     "LOAN_DRAFT_RECONCILIATION_REQUIRED"
    );
   }

   if(!sameScope(initial,currentScope())){
    return denied(
     "LOAN_DRAFT_RECONCILIATION_REQUIRED"
    );
   }

   return {
    httpStatus:response.status,
    body
   };

  }catch{

   return denied(
    "LOAN_DRAFT_RECONCILIATION_REQUIRED"
   );
  }
 }

 return Object.freeze({execute});
}

module.exports=Object.freeze({
 OPERATIONS,
 prepareLoanRequest,
 createNativeLoanHttps
});
