"use strict";

const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");

const {
 createNativeCustomerPhotoHttps
}=require("./nativeCustomerPhotoHttps.T3R19.cjs");

const bearer="a".repeat(64);

const binding=createHash("sha256")
 .update("PAISARULE_NATIVE_BINDING_V1:"+bearer)
 .digest("hex");

const scope={
 ownerId:"11111111-1111-1111-1111-111111111111",
 businessId:"22222222-2222-2222-2222-222222222222",
 branchId:"33333333-3333-3333-3333-333333333333",
 binding
};

const id="44444444-4444-4444-4444-444444444444";

const bytes=Buffer.from([137,80,78,71,13,10,26,10]);

let mode="ok",current=scope,calls=0;

const client=createNativeCustomerPhotoHttps({

 enabled:true,

 fetchImpl:async(url,init)=>{

  calls++;

  assert.equal(url,
   "https://native-api.paisarule.com/native/v1/owner/storage/customers/media/original/"+id
  );

  const headers=new Headers(init.headers);

  assert.equal(headers.get("authorization"),"Bearer "+bearer);

  assert.equal(headers.get("x-paisarule-session-binding"),binding);

  assert.equal(init.method,"GET");
  assert.equal(init.redirect,"manual");
  assert.equal(init.credentials,"omit");

  if(mode==="redirect")
   return new Response(null,{status:302});

  if(mode==="revoked")current=null;

  if(mode==="unauthorized")
   return new Response(null,{status:401});

  return new Response(bytes,{

   headers:{
    "content-type":mode==="mime"?"image/jpeg":"image/png",
    "content-length":mode==="large"
     ?String(17*1024*1024)
     :String(bytes.length)
   }
  });
 }
});

(async()=>{

 const disabled=createNativeCustomerPhotoHttps({
  enabled:false,
  fetchImpl:()=>{throw Error("network");}
 });

 assert.equal(
  (await disabled.execute(id,scope,bearer,()=>scope)).httpStatus,503
 );

 console.log("PASS: Disabled transport");

 assert.equal(
  (await client.execute("invalid",scope,bearer,()=>scope)).httpStatus,400
 );

 assert.equal(calls,0);

 console.log("PASS: Invalid media ID denied");

 assert.equal(
  (await client.execute(id,scope,"b".repeat(64),()=>scope)).httpStatus,401
 );

 assert.equal(calls,0);

 console.log("PASS: Incorrect binding denied");

 const good=await client.execute(id,scope,bearer,()=>current);

 assert.equal(good.httpStatus,200);

 assert.deepEqual(
  Buffer.from(good.body.base64,"base64"),bytes
 );

 assert.equal(good.body.mimeType,"image/png");
 assert.equal(good.body.mediaId,id);

 console.log("PASS: Original bytes preserved");

 for(const [m,status] of [
  ["redirect",503],
  ["unauthorized",401],
  ["mime",415],
  ["large",503],
  ["revoked",401]
 ]){

  mode=m;
  current=scope;

  assert.equal(
   (await client.execute(id,scope,bearer,()=>current)).httpStatus,
   status
  );

  console.log("PASS: "+m+" denied");
 }

 console.log("PASS: Windows photo transport offline tests");

})().catch(e=>{
 console.error(e);
 process.exitCode=1;
});
