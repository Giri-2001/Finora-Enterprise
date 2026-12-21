"use strict";

const {test}=require("node:test");

const assert=require("node:assert/strict");

const {createHash}=require("node:crypto");

const {
 createNativeCustomerWriteHttps
}=require("./nativeCustomerWriteHttps.T3R37F.cjs");

test("R37F privileged Customer Write transport",async()=>{

 const originalFetch=globalThis.fetch;

 let networkCalls=0;

 globalThis.fetch=()=>{
  networkCalls++;
  throw Error("NETWORK_FORBIDDEN");
 };

 try{

  const TOKEN="12".repeat(32);

  const hash=x=>createHash("sha256")
   .update(x).digest("hex");

  const scope={
   ownerId:"12345678-1234-1234-1234-123456789abc",
   businessId:"22345678-1234-1234-1234-123456789abc",
   branchId:"32345678-1234-1234-1234-123456789abc",
   binding:hash("PAISARULE_NATIVE_BINDING_V1:"+TOKEN)
  };

  const draftId="42345678-1234-1234-1234-123456789abc";
  const requestId="52345678-1234-1234-1234-123456789abc";
  const mediaId="62345678-1234-1234-1234-123456789abc";

  const customerId="PAISA-CUS-000001";

  const bytes=new Uint8Array([255,0,16,128,30,75]);

  const sha256=hash(bytes);

  const identity={mediaId,draftId};

  const target={
   draftId,
   customerId,
   customerRevision:1
  };

  const save={
   requestId,
   draftId,
   revision:1
  };

  const cases=new Map([
   ["save",save],
   ["update",{...save,customerId,customerRevision:1}],
   ["draft/patch",{
    draftId,
    revision:0,
    currentStep:1,
    patch:{fullName:"Mock Customer"}
   }],
   ["draft/recover",{draftId}],
   ["draft/discover",{}],
   ["draft/cancel",{draftId,revision:1}],
   ["draft/edit/start",target],
   ["draft/edit/recover",{draftId,customerId}],
   ["draft/edit/discover",{customerId}],
   ["media/start",{
    ...identity,
    originalBytes:bytes.length,
    originalSha256:sha256,
    partBytes:5242880
   }],
   ["media/status",identity],
   ["media/part",{
    ...identity,
    partNumber:1,
    sha256,
    bytes
   }],
   ["media/finish",identity],
   ["media/replace",{
    ...identity,
    revision:1,
    originalBytes:bytes.length,
    originalSha256:sha256
   }]
  ]);

  let calls=0;
  let current=scope;
  let mode="valid";

  const client=createNativeCustomerWriteHttps({

   enabled:true,

   fetchImpl:async(input,init)=>{

    calls++;

    const url=new URL(input);

    assert.equal(
     url.origin,
     "https://native-api.paisarule.com"
    );

    const prefix="/native/v1/owner/storage/customers/";

    assert.ok(url.pathname.startsWith(prefix));

    assert.equal(url.search,"");

    const op=url.pathname.slice(prefix.length);

    assert.ok(cases.has(op));

    assert.equal(init.method,"POST");

    assert.equal(
     init.headers.Authorization,
     "Bearer "+TOKEN
    );

    assert.equal(
     init.headers["X-Paisarule-Session-Binding"],
     scope.binding
    );

    assert.equal(init.redirect,"manual");

    assert.equal(init.credentials,"omit");

    if(op==="media/part"){

     assert.deepEqual(
      Buffer.from(init.body),
      Buffer.from(bytes)
     );

     assert.equal(
      init.headers["X-Paisarule-Part-Sha256"],
      sha256
     );

    }else{

     assert.deepEqual(
      JSON.parse(Buffer.from(init.body).toString()),
      cases.get(op)
     );
    }

    if(mode==="redirect"){

     return new Response(null,{
      status:302,
      headers:{Location:"https://invalid.example"}
     });
    }

    if(mode==="network-error")
     throw Error("MOCK_NETWORK_ERROR");

    if(mode==="private-field")
     return Response.json({sessionToken:TOKEN});

    if(mode==="scope-changed")
     current={...scope,binding:"00".repeat(32)};

    return Response.json({
     success:true,
     mock:true
    });
   }
  });

  const disabled=createNativeCustomerWriteHttps();

  assert.equal(
   (await disabled.execute(
    "save",save,scope,TOKEN,()=>scope
   )).httpStatus,
   503
  );

  assert.equal(
   (await client.execute(
    "https://invalid.example",{},scope,TOKEN,()=>scope
   )).httpStatus,
   400
  );

  assert.equal(
   (await client.execute(
    "save",{...save,ownerId:scope.ownerId},
    scope,TOKEN,()=>scope
   )).httpStatus,
   400
  );

  assert.equal(
   (await client.execute(
    "save",{...save,revision:0},
    scope,TOKEN,()=>scope
   )).httpStatus,
   400
  );

  assert.equal(
   (await client.execute(
    "save",save,scope,"ff".repeat(32),()=>scope
   )).httpStatus,
   401
  );

  assert.equal(
   (await client.execute(
    "save",save,scope,TOKEN,()=>null
   )).httpStatus,
   401
  );

  assert.equal(
   (await client.execute(
    "media/part",
    {...cases.get("media/part"),sha256:"00".repeat(32)},
    scope,TOKEN,()=>scope
   )).httpStatus,
   400
  );

  assert.equal(calls,0);

  console.log("PASS: Disabled transport and arbitrary operation denied");
  console.log("PASS: Invalid intent and incorrect original hash denied");
  console.log("PASS: Session binding and scope enforced");

  for(const [operation,payload] of cases){

   const result=await client.execute(
    operation,payload,scope,TOKEN,()=>current
   );

   assert.equal(result.httpStatus,200);

   console.log("PASS: Fixed operation - "+operation);
  }

  assert.equal(calls,14);

  for(const failure of [
   "redirect",
   "network-error",
   "private-field",
   "scope-changed"
  ]){

   mode=failure;
   current=scope;

   const before=calls;

   const result=await client.execute(
    "save",save,scope,TOKEN,()=>current
   );

   assert.equal(result.httpStatus,503);

   assert.equal(
    result.body.error,
    "RECONCILIATION_REQUIRED"
   );

   assert.equal(calls,before+1);

   console.log("PASS: Safe rejection - "+failure);
  }

  assert.equal(networkCalls,0);

  console.log("PASS: Fourteen operation contracts");
  console.log("PASS: Original request IDs preserved");
  console.log("PASS: Original photo bytes preserved");
  console.log("PASS: No automatic retry");
  console.log("PASS: No production fetch");

 }finally{

  globalThis.fetch=originalFetch;
 }
});