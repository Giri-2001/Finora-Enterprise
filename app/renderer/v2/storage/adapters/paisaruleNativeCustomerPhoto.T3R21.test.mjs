import assert from "node:assert/strict";

import {
 readNativeCustomerPhoto
} from "./paisaruleCloudCustomerTransport.D521.ts";

const scope={
 ownerId:"11111111-1111-1111-1111-111111111111",
 businessId:"22222222-2222-2222-2222-222222222222",
 branchId:"33333333-3333-3333-3333-333333333333",
 binding:"a".repeat(64)
};

const session={
 ...scope,
 success:true,
 httpStatus:200,
 role:"OWNER",
 status:"OWNER_SESSION_VALID",
 databaseNow:"2026-12-19T00:00:00Z",
 expiresAt:"2026-12-19T01:00:00Z"
};

const mediaId="44444444-4444-4444-4444-444444444444";

const reference="/owner/storage/customers/media/original/"+mediaId;

const data={
 success:true,
 mediaId,
 mimeType:"image/png",
 base64:"iVBORw0KGgo="
};

let calls=0,mode="ok",active=0,live=true;

const readPhoto=async(id,binding)=>{

 assert.equal(id,mediaId);
 assert.equal(binding,scope.binding);

 calls++;

 assert.equal(++active,1);

 await new Promise(r=>setTimeout(r,5));

 active--;

 if(mode==="revoked")live=false;

 return {
  httpStatus:200,
  body:mode==="mime"
   ?{...data,mimeType:"image/jpeg"}
   :data
 };
};

function native(origin){

 const win={

  location:{
   origin,
   protocol:origin.startsWith("paisarule-app:")?"paisarule-app:":"https:",
   hostname:origin.startsWith("paisarule-app:")?"app":"localhost",
   port:""
  },

  isSecureContext:true,

  paisaruleNativeReception:{
   validate:async()=>session
  },

  paisaruleNativeCustomers:origin.startsWith("paisarule-app:")
   ?{readPhoto}:{},

  paisaruleNativeCustomerPhotos:origin==="https://localhost"
   ?{readPhoto}:undefined
 };

 win.top=win;

 globalThis.window=win;

 globalThis.fetch=()=>{
  throw Error("Unexpected network");
 };
}

for(const origin of ["paisarule-app://app","https://localhost"]){

 native(origin);

 const blob=await readNativeCustomerPhoto(reference,scope,()=>live);

 assert.equal(blob.type,"image/png");

 assert.deepEqual(
  Buffer.from(await blob.arrayBuffer()),
  Buffer.from(data.base64,"base64")
 );

 console.log("PASS: "+origin+" original photo bytes");
}

let before=calls;

await assert.rejects(
 readNativeCustomerPhoto("https://example.invalid/photo",scope,()=>true),
 /INVALID_NATIVE_PHOTO_REFERENCE/
);

await assert.rejects(
 readNativeCustomerPhoto(reference,{...scope,binding:"b".repeat(64)},()=>true),
 /CLOUD_SESSION_SCOPE_CHANGED/
);

assert.equal(calls,before);

console.log("PASS: Foreign photo route and mismatched scope denied");

await Promise.all([
 readNativeCustomerPhoto(reference,scope,()=>true),
 readNativeCustomerPhoto(reference,scope,()=>true)
]);

console.log("PASS: Native photo reads serialized");

mode="mime";

await assert.rejects(
 readNativeCustomerPhoto(reference,scope,()=>true),
 /INVALID_NATIVE_PHOTO_FORMAT/
);

console.log("PASS: Invalid photo format denied");

mode="revoked";

await assert.rejects(
 readNativeCustomerPhoto(reference,scope,()=>live),
 /NATIVE_PHOTO_CONTEXT_CHANGED/
);

before=calls;

await assert.rejects(
 readNativeCustomerPhoto(reference,scope,()=>false),
 /NATIVE_PHOTO_CONTEXT_CHANGED/
);

assert.equal(calls,before);

console.log("PASS: Revoked or cancelled photo not delivered");

window={location:{origin:"https://paisarule.com"}};

await assert.rejects(
 readNativeCustomerPhoto(reference,scope,()=>true),
 /NATIVE_CUSTOMER_PLATFORM_REQUIRED/
);

console.log("PASS: Website not routed through Native photo bridge");
