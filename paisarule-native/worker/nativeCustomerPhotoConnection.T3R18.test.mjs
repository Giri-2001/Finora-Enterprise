import assert from "node:assert/strict";

import {
 createNativeCustomerPhotoConnection
} from "./nativeCustomerPhotoConnection.T3R18.mjs";

import {createHash} from "node:crypto";

const token="a".repeat(64);

const binding=createHash("sha256")
 .update("PAISARULE_NATIVE_BINDING_V1:"+token)
 .digest("hex");

const scope={
 role:"OWNER",
 ownerId:"11111111-1111-1111-1111-111111111111",
 businessId:"22222222-2222-2222-2222-222222222222",
 branchId:"33333333-3333-3333-3333-333333333333"
};

const id="44444444-4444-4444-4444-444444444444";

const key=[
 "customers",scope.ownerId,scope.businessId,
 scope.branchId,id,"original"
].join("/");

const bytes=Uint8Array.from([137,80,78,71,13,10,26,10]);

const meta={
 key,size:bytes.length,etag:"etag",version:"1"
};

const env={
 PAISARULE_NATIVE_ENABLED:"1",
 PAISARULE_NATIVE_CUSTOMER_PHOTO_RELEASE_APPROVED:"1",
 PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:"b".repeat(64),
 PAISARULE_PRIVATE_PHOTO_READ_SECRET:"c".repeat(64),

 PAISARULE_CUSTOMER_MEDIA:{
  head:async()=>meta,
  get:async()=>({
   ...meta,
   body:new Response(bytes).body,
   arrayBuffer:async()=>bytes.buffer
  })
 }
};

let authCalls=0,signCalls=0,upstreamCalls=0;

const gateway=createNativeCustomerPhotoConnection({

 existingFetch:async()=>new Response("existing",{status:202}),

 authFactory:()=>({

  verifySession:async(t)=>{

   assert.equal(t,token);

   authCalls++;

   return {
    ...scope,
    success:true,
    status:"OWNER_SESSION_VALID",
    databaseNow:"2026-12-19T00:00:00Z",
    expiresAt:"2026-12-19T01:00:00Z"
   };
  }
 }),

 protocolFactory:()=>({

  sign:async(authorization,input)=>{

   assert.equal(authorization,"Bearer "+token);
   assert.equal(input.mediaId,id);
   assert.deepEqual(input.scope,scope);

   signCalls++;

   return {
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify(input)
   };
  }
 }),

 upstreamFetch:async(url,init)=>{

  assert.equal(
   url,
   "https://api.paisarule.com/internal/customer-photo/authorize"
  );

  assert.equal(init.method,"POST");
  assert.equal(init.redirect,"manual");

  upstreamCalls++;

  return Response.json({
   ...scope,
   allowed:true,
   customerCommitted:true,
   status:"VERIFIED",
   mediaId:id,
   objectKey:key,
   originalBytes:bytes.length,
   sha256:"f".repeat(64)
  });
 }
});

function req(){

 const request=new Request(
  "https://native-api.paisarule.com/native/v1/owner/storage/customers/media/original/"+id,
  {headers:{
   Authorization:"Bearer "+token,
   "X-Paisarule-Session-Binding":binding,
   "CF-Connecting-IP":"192.0.2.1"
  }}
 );

 Object.defineProperty(
  request,"cf",{value:{colo:"BOM"}}
 );

 return request;
}

let response=await gateway(req(),{});

assert.equal(response.status,503);

assert.equal(authCalls,0);

console.log("PASS: Release disabled by default");

response=await gateway(req(),env);

assert.equal(response.status,200);

assert.equal(authCalls,2);
assert.equal(signCalls,2);
assert.equal(upstreamCalls,2);

assert.deepEqual(
 new Uint8Array(await response.arrayBuffer()),bytes
);

console.log("PASS: Session and signed authorization callbacks connected");
console.log("PASS: Original photo bytes preserved");

response=await gateway(req(),{
 ...env,
 PAISARULE_PRIVATE_PHOTO_READ_SECRET:""
});

assert.equal(response.status,401);

assert.equal(upstreamCalls,2);

console.log("PASS: Missing secret fails closed");
console.log("PASS: R18 mock tests; no production requests");
