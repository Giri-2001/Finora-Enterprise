"use strict";

const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");

const {
 OPERATIONS,
 prepareLoanRequest,
 createNativeLoanHttps
}=require("./nativeLoanHttps.T4R4A2.cjs");

async function main(){

 const bearer="a".repeat(64);

 const binding=createHash("sha256")
  .update(
   "PAISARULE_NATIVE_BINDING_V1:"+bearer
  )
  .digest("hex");

 const scope={
  ownerId:"12345678-1234-1234-1234-123456789abc",
  businessId:"22345678-1234-1234-1234-123456789abc",
  branchId:"32345678-1234-1234-1234-123456789abc",
  binding
 };

 const base=
  "https://native-api.paisarule.com/native/v1/owner/storage/loans/draft/";

 let calls=0;
 let actualUrl="";
 let actualBody="";
 let current={...scope};

 let responseMode="valid";

 const transport=createNativeLoanHttps({

  enabled:true,

  fetchImpl:async(url,init)=>{

   calls++;
   actualUrl=url;
   actualBody=init.body;

   assert.equal(init.method,"POST");
   assert.equal(init.redirect,"manual");
   assert.equal(init.credentials,"omit");

   const headers=new Headers(init.headers);

   assert.equal(
    headers.get("authorization"),
    "Bearer "+bearer
   );

   assert.equal(
    headers.get("x-paisarule-session-binding"),
    binding
   );

   assert.equal(headers.has("cookie"),false);

   if(responseMode==="revoked"){
    current=null;
   }

   if(responseMode==="redirect"){
    return new Response(null,{status:302});
   }

   if(responseMode==="invalid"){
    return new Response("invalid",{
     status:200,
     headers:{"content-type":"text/plain"}
    });
   }

   if(responseMode==="private"){
    return new Response(
     JSON.stringify({token:bearer}),
     {
      status:200,
      headers:{"content-type":"application/json"}
     }
    );
   }

   if(responseMode==="large"){
    return new Response(
     JSON.stringify({
      data:"x".repeat(2162689)
     }),
     {
      status:200,
      headers:{"content-type":"application/json"}
     }
    );
   }

   return new Response(
    JSON.stringify({success:true}),
    {
     status:200,
     headers:{"content-type":"application/json"}
    }
   );
  }
 });

 const disabled=createNativeLoanHttps({
  enabled:false,
  fetchImpl:async()=>{
   throw Error("DISABLED_TRANSPORT_DISPATCH");
  }
 });

 assert.equal(
  (
   await disabled.execute(
    "portfolio","{}",scope,bearer,()=>scope
   )
  ).httpStatus,
  503
 );

 console.log("PASS: Disabled transport denied");

 assert.equal(OPERATIONS.length,17);

 for(const operation of OPERATIONS){

  const body='{ "mock": true }';

  const result=await transport.execute(
   operation,
   body,
   scope,
   bearer,
   ()=>current
  );

  assert.equal(result.httpStatus,200);

  assert.equal(
   actualUrl,
   base+operation
  );

  assert.equal(actualBody,body);
 }

 console.log("PASS: Exact 17 Loan HTTPS routes");
 console.log("PASS: Original JSON bytes preserved");

 const bytes=Buffer.from([
  0,1,25,128,200,255
 ]);

 const sha256=createHash("sha256")
  .update(bytes)
  .digest("hex");

 const documentBody=JSON.stringify({
  mockDocument:{
   data:bytes.toString("base64"),
   sha256
  }
 });

 const prepared=prepareLoanRequest(
  "document-upload",
  documentBody,
  bearer
 );

 assert.equal(prepared.body,documentBody);

 await transport.execute(
  "document-upload",
  documentBody,
  scope,
  bearer,
  ()=>current
 );

 assert.equal(actualBody,documentBody);

 const document=JSON.parse(
  actualBody
 ).mockDocument;

 assert.deepEqual(
  Buffer.from(document.data,"base64"),
  bytes
 );

 assert.equal(document.sha256,sha256);

 console.log("PASS: Document bytes and hash preserved");

 const before=calls;

 const invalidInputs=[
  ["collections/save","{}"],
  ["unknown","{}"],
  ["portfolio","[]"],
  ["portfolio","{broken"],
  ["portfolio",JSON.stringify({
   token:bearer
  })],
  ["portfolio",JSON.stringify({
   data:"x".repeat(1024)
  })]
 ];

 for(const [operation,body] of invalidInputs){

  const result=await transport.execute(
   operation,body,scope,bearer,()=>current
  );

  assert.equal(result.httpStatus,400);
 }

 assert.equal(calls,before);

 console.log("PASS: Invalid route and request denied");
 console.log("PASS: Request limit and private fields denied");

 const invalidBearer=await transport.execute(
  "portfolio","{}",scope,"invalid",()=>current
 );

 assert.equal(invalidBearer.httpStatus,401);

 const wrongBinding=await transport.execute(
  "portfolio",
  "{}",
  {...scope,binding:"b".repeat(64)},
  bearer,
  ()=>current
 );

 assert.equal(wrongBinding.httpStatus,401);

 current={...scope,branchId:
  "42345678-1234-1234-1234-123456789abc"
 };

 const wrongBranch=await transport.execute(
  "portfolio","{}",scope,bearer,()=>current
 );

 assert.equal(wrongBranch.httpStatus,401);

 assert.equal(calls,before);

 console.log("PASS: Bearer, binding and branch isolation");

 current={...scope};

 for(const mode of [
  "redirect",
  "invalid",
  "large",
  "private"
 ]){

  responseMode=mode;

  const previous=calls;

  const result=await transport.execute(
   "portfolio","{}",scope,bearer,()=>current
  );

  assert.equal(result.httpStatus,503);
  assert.equal(calls,previous+1);
 }

 console.log("PASS: Redirect and invalid response denied");
 console.log("PASS: Bounded response enforced");
 console.log("PASS: Secret response fields denied");
 console.log("PASS: No automatic retries");

 responseMode="revoked";

 const revoked=await transport.execute(
  "portfolio","{}",scope,bearer,()=>current
 );

 assert.equal(revoked.httpStatus,503);

 console.log("PASS: Session changed during response denied");
 console.log("PASS: Every network response mocked");
 console.log("T4R4A2_OFFLINE_TEST=PASS");
}

main().catch(error=>{
 console.error(error);
 process.exitCode=1;
});
