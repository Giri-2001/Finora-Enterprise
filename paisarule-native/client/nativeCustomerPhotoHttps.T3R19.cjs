"use strict";

const {createHash}=require("node:crypto");

const BASE="https://native-api.paisarule.com/native/v1/owner/storage/customers/media/original/";

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const SHA=/^[a-f0-9]{64}$/;

const MAX=16*1024*1024;

const deny=(error,httpStatus=503)=>
 ({httpStatus,body:{success:false,error}});

const same=(a,b)=>a&&b&&[
 "ownerId","businessId","branchId","binding"
].every(k=>a[k]===b[k]);

function imageType(bytes){

 const m=(o,a)=>a.every((n,i)=>bytes[o+i]===n);

 if(m(0,[255,216,255]))return "image/jpeg";

 if(m(0,[137,80,78,71,13,10,26,10]))return "image/png";

 if(m(0,[82,73,70,70])&&m(8,[87,69,66,80]))
  return "image/webp";

 if(m(0,[71,73,70,56,55,97])||
    m(0,[71,73,70,56,57,97]))
  return "image/gif";

 if(m(4,[102,116,121,112])&&
   (m(8,[97,118,105,102])||
    m(8,[97,118,105,115])))
  return "image/avif";

 return null;
}

async function readBytes(response){

 const declared=response.headers.get("content-length")||"";
 const encoding=response.headers.get("content-encoding");

 if(!/^\d+$/.test(declared)||
    Number(declared)<1||
    Number(declared)>MAX||
    (encoding&&encoding!=="identity"))
  throw Error("INVALID_PHOTO_LENGTH");

 const reader=response.body?.getReader();

 if(!reader)throw Error("EMPTY_PHOTO");

 let size=0;
 const chunks=[];

 try{

  for(;;){

   const {done,value}=await reader.read();

   if(done)break;

   size+=value.byteLength;

   if(size>Number(declared)||size>MAX)
    throw Error("PHOTO_TOO_LARGE");

   chunks.push(Buffer.from(value));
  }

  if(size!==Number(declared))
   throw Error("PHOTO_LENGTH_MISMATCH");

  return Buffer.concat(chunks,size);

 }finally{

  void reader.cancel().catch(()=>{});
  reader.releaseLock();
 }
}

function createNativeCustomerPhotoHttps({
 enabled=false,
 fetchImpl=globalThis.fetch
}={}){

 if(typeof enabled!=="boolean"||
    typeof fetchImpl!=="function")
  throw Error("INVALID_CONFIGURATION");

 return Object.freeze({

  async execute(mediaId,scope,bearer,currentScope){

   if(!enabled)
    return deny("NATIVE_CUSTOMER_PHOTO_DISABLED");

   if(typeof mediaId!=="string"||!UUID.test(mediaId))
    return deny("INVALID_PHOTO_ID",400);

   if(typeof bearer!=="string"||
      !SHA.test(bearer)||!scope||
      !["ownerId","businessId","branchId"].every(
       k=>typeof scope[k]==="string"&&UUID.test(scope[k])
      )||
      scope.binding!==createHash("sha256")
       .update("PAISARULE_NATIVE_BINDING_V1:"+bearer)
       .digest("hex")||
      typeof currentScope!=="function"||
      !same(scope,currentScope()))
    return deny("SESSION_INVALID",401);

   let response;

   try{

    response=await fetchImpl(BASE+mediaId,{

     method:"GET",

     headers:{
      Accept:"image/jpeg,image/png,image/webp,image/gif,image/avif",
      Authorization:"Bearer "+bearer,
      "X-Paisarule-Session-Binding":scope.binding
     },

     credentials:"omit",
     cache:"no-store",
     redirect:"manual",
     signal:AbortSignal.timeout(30000)
    });

    if(response.redirected||response.status!==200){

     const status=[400,401,403,404,405,415,503]
      .includes(response.status)?response.status:503;

     return deny("PRIVATE_PHOTO_UNAVAILABLE",status);
    }

    const type=response.headers.get("content-type");

    const bytes=await readBytes(response);

    if(imageType(bytes)!==type||!type)
     return deny("INVALID_PHOTO_FORMAT",415);

    if(!same(scope,currentScope()))
     return deny("SESSION_INVALID",401);

    return {
     httpStatus:200,
     body:{
      success:true,
      mediaId,
      mimeType:type,
      base64:bytes.toString("base64")
     }
    };

   }catch{

    return deny("PRIVATE_PHOTO_UNAVAILABLE");

   }finally{

    if(response?.body&&!response.body.locked)
     void response.body.cancel().catch(()=>{});
   }
  }
 });
}

module.exports=Object.freeze({createNativeCustomerPhotoHttps});
