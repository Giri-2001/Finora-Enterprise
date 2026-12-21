import assert from "node:assert/strict";
import {test} from "node:test";
import {createHash} from "node:crypto";
import {createRequire} from "node:module";

test("R37D authenticated Customer Write connection",async()=>{

 const previousFetch=globalThis.fetch;

 let realFetchCalls=0;

 globalThis.fetch=()=>{
  realFetchCalls++;
  throw Error("NETWORK_FORBIDDEN");
 };

 try{

  const {
   createNativeCustomerWriteConnection
  }=await import(
   "./nativeCustomerWriteConnection.T3R37D.mjs"
  );

  const {
   createCustomerWriteVerifier
  }=createRequire(import.meta.url)(
   "../../paisarule-api/paisaruleCustomerWriteVerifier.D521.js"
  );

  const TOKEN="12".repeat(32);
  const SECRET="ab".repeat(32);
  const auth="Bearer "+TOKEN;

  const binding=createHash("sha256")
   .update("PAISARULE_NATIVE_BINDING_V1:"+TOKEN)
   .digest("hex");

  const ownerId="12345678-1234-1234-1234-123456789abc";
  const businessId="22345678-1234-1234-1234-123456789abc";
  const branchId="32345678-1234-1234-1234-123456789abc";

  const env={
   PAISARULE_NATIVE_ENABLED:"1",
   PAISARULE_NATIVE_CUSTOMER_WRITE_RELEASE_APPROVED:"1",
   PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:"cd".repeat(32),
   PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET:SECRET
  };

  const now=Date.now();

  const session={
   success:true,
   status:"OWNER_SESSION_VALID",
   role:"OWNER",
   ownerId,
   businessId,
   branchId,
   ownerName:"Mock Owner",
   businessName:"Mock Business",
   branchName:"Mock Branch",
   username:"mockowner",
   loginAt:new Date(now-1000).toISOString(),
   databaseNow:new Date(now).toISOString(),
   expiresAt:new Date(now+3600000).toISOString()
  };

  const body='{"requestId":"R37D-MOCK-ONLY"}';

  const nonces=new Set();

  const verifier=createCustomerWriteVerifier({

   secretHex:SECRET,

   nonceAdmission:{

    async admit({nonceKey}){

     if(nonces.has(nonceKey))return false;

     nonces.add(nonceKey);

     return true;
    }
   }
  });

  let mode="valid";
  let sessionCalls=0;
  let writeCalls=0;

  const sequence=[];

  const handle=createNativeCustomerWriteConnection({

   existingFetch:async()=>new Response("EXISTING"),

   upstreamFetch:async(input,init)=>{

    const url=new URL(input);

    assert.equal(url.origin,"https://api.paisarule.com");

    assert.equal(init.redirect,"manual");

    assert.equal(init.credentials,"omit");

    assert.equal(
     new Headers(init.headers).get("authorization"),
     auth
    );

    if(url.pathname==="/owner/auth/session"){

     sessionCalls++;

     sequence.push("VERIFY");

     assert.equal(init.method,"GET");

     if(mode==="invalid"){
      return Response.json({
       success:false,
       error:"SESSION_INVALID"
      },{status:401});
     }

     if(mode==="unavailable"){
      throw Error("MOCK_SERVER_UNAVAILABLE");
     }

     if(mode==="expired"){
      return Response.json({
       ...session,
       expiresAt:new Date(now-1000).toISOString()
      });
     }

     if(mode==="wrong-role"){
      return Response.json({
       ...session,
       role:"STAFF"
      });
     }

     return Response.json(session);
    }

    assert.ok([
     "/owner/storage/customers/save",
     "/owner/storage/customers/update"
    ].includes(url.pathname));

    writeCalls++;

    sequence.push("WRITE");

    assert.equal(init.method,"POST");

    assert.equal(Buffer.from(init.body).toString(),body);

    const headers=Object.fromEntries(
     new Headers(init.headers)
    );

    assert.equal(
     await verifier({
      method:"POST",
      url:url.pathname,
      headers,
      rawHeaders:Object.entries(headers).flat()
     },Buffer.from(init.body)),
     true
    );

    return Response.json({
     success:true,
     data:{mock:true}
    });
   }
  });

  function makeRequest(route="save",bindingValue=binding){

   const r=new Request(
    "https://native-api.paisarule.com/native/v1/owner/storage/customers/"+route,
    {
     method:"POST",
     headers:{
      Authorization:auth,
      "X-Paisarule-Session-Binding":bindingValue,
      "Content-Type":"application/json",
      "CF-Connecting-IP":"192.0.2.1"
     },
     body
    }
   );

   Object.defineProperty(r,"cf",{
    value:{colo:"TST"}
   });

   return r;
  }

  const previous=await handle(
   makeRequest("read"),
   env
  );

  assert.equal(await previous.text(),"EXISTING");

  assert.equal(
   (await handle(makeRequest(),{})).status,
   503
  );

  assert.equal(
   (await handle(
    makeRequest("save","00".repeat(32)),
    env
   )).status,
   401
  );

  assert.equal(
   (await handle(
    makeRequest(),
    {...env,PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:""}
   )).status,
   503
  );

  assert.equal(sessionCalls,0);
  assert.equal(writeCalls,0);

  console.log("PASS: Existing routes preserved");
  console.log("PASS: Disabled release, incorrect binding and missing authority denied");

  for(const invalidMode of [

   "invalid",
   "expired",
   "wrong-role",
   "unavailable"

  ]){

   mode=invalidMode;

   const before=writeCalls;

   const result=await handle(
    makeRequest(),
    env
   );

   assert.ok([401,503].includes(result.status));

   assert.equal(writeCalls,before);

   console.log(
    "PASS: Write denied - "+invalidMode
   );
  }

  mode="valid";

  sequence.length=0;

  for(const route of ["save","update"]){

   const result=await handle(
    makeRequest(route),
    env
   );

   assert.equal(result.status,200);

   assert.deepEqual(
    await result.json(),
    {success:true,data:{mock:true}}
   );
  }

  assert.deepEqual(sequence,[
   "VERIFY","WRITE",
   "VERIFY","WRITE"
  ]);

  assert.equal(writeCalls,2);

  assert.equal(realFetchCalls,0);

  console.log("PASS: Existing Owner Auth runtime verified");
  console.log("PASS: Fresh session verification before every write");
  console.log("PASS: Add Customer signed mock request");
  console.log("PASS: Edit Customer signed mock request");
  console.log("PASS: No production fetch");

 }finally{

  globalThis.fetch=previousFetch;
 }
});