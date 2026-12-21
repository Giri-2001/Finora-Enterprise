import assert from "node:assert/strict";
import {test} from "node:test";
import {createHash} from "node:crypto";
import {createRequire} from "node:module";

test("R37C native write gateway - offline",async()=>{

 const originalFetch=globalThis.fetch;

 let realFetchCalls=0;

 globalThis.fetch=()=>{
  realFetchCalls++;
  throw Error("NETWORK_FORBIDDEN");
 };

 try{

  const {
   createNativeCustomerWriteGateway
  }=await import("./nativeCustomerWriteGateway.T3R37C.mjs");

  const {
   createCustomerWriteVerifier
  }=createRequire(import.meta.url)(
   "../../paisarule-api/paisaruleCustomerWriteVerifier.D521.js"
  );

  const SECRET="ab".repeat(32);
  const TOKEN="12".repeat(32);
  const auth="Bearer "+TOKEN;

  const binding=createHash("sha256")
   .update("PAISARULE_NATIVE_BINDING_V1:"+TOKEN)
   .digest("hex");

  const id="12345678-1234-1234-1234-123456789abc";

  const env={
   PAISARULE_NATIVE_ENABLED:"1",
   PAISARULE_NATIVE_CUSTOMER_WRITE_RELEASE_APPROVED:"1",
   PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET:SECRET
  };

  const session={
   success:true,
   status:"OWNER_SESSION_VALID",
   role:"OWNER",
   binding,
   ownerId:id,
   businessId:id,
   branchId:id
  };

  const roots="/owner/storage/customers/";

  const routes=[
   "save",
   "update",
   "draft/patch",
   "draft/recover",
   "draft/discover",
   "draft/cancel",
   "draft/edit/start",
   "draft/edit/recover",
   "draft/edit/discover"
  ];

  const body='{"requestId":"synthetic-mock-only"}';

  const nonces=new Set();

  const verify=createCustomerWriteVerifier({
   secretHex:SECRET,
   nonceAdmission:{
    async admit({nonceKey}){
     if(nonces.has(nonceKey))return false;
     nonces.add(nonceKey);
     return true;
    }
   }
  });

  let calls=0;
  let mode="ok";
  let scope=session;

  const handle=createNativeCustomerWriteGateway({

   existingFetch:async()=>new Response("EXISTING"),

   verifyNativeSession:async({authorization})=>{
    assert.equal(authorization,auth);
    return scope;
   },

   fetchUpstream:async(url,init)=>{

    calls++;

    const path=new URL(url).pathname;

    assert.equal(url,"https://api.paisarule.com"+path);
    assert.ok(routes.includes(path.slice(roots.length)));
    assert.equal(init.redirect,"manual");
    assert.equal(init.method,"POST");

    const raw=Buffer.from(init.body);

    assert.equal(raw.toString(),body);

    const req={
     method:"POST",
     url:path,
     headers:init.headers,
     rawHeaders:Object.entries(init.headers).flat()
    };

    assert.equal(
     await verify(req,Buffer.from(body+" ")),
     false
    );

    assert.equal(await verify(req,raw),true);
    assert.equal(await verify(req,raw),false);

    if(mode==="throw")
     throw Error("MOCK_FAILURE");

    if(mode==="redirect")
     return new Response(null,{
      status:302,
      headers:{Location:"https://invalid.example"}
     });

    return Response.json({
     success:true,
     data:{mock:true}
    });
   }
  });

  function request(route="save",opts={}){

   const method=opts.method||"POST";

   const r=new Request(
    "https://native-api.paisarule.com/native/v1"+roots+route,
    {
     method,
     headers:{
      Authorization:auth,
      "X-Paisarule-Session-Binding":binding,
      "Content-Type":"application/json",
      "CF-Connecting-IP":"192.0.2.1",
      ...opts.headers
     },
     ...(method==="POST"?{body:opts.body??body}:{})
    }
   );

   if(!opts.noIngress)
    Object.defineProperty(r,"cf",{value:{colo:"TST"}});

   return r;
  }

  assert.equal(
   await (await handle(request("read"),env)).text(),
   "EXISTING"
  );

  assert.equal((await handle(request(),{})).status,503);

  assert.equal(
   (await handle(request("save",{method:"GET"}),env)).status,
   405
  );

  assert.equal(
   (await handle(request("save?x=1"),env)).status,
   400
  );

  assert.equal(
   (await handle(request("save",{noIngress:true}),env)).status,
   403
  );

  for(const headers of [
   {Cookie:"a=b"},
   {Origin:"https://paisarule.com"},
   {"x-pr-write-signature":"00"},
   {"X-Paisarule-Session-Binding":"00".repeat(32)}
  ]){
   assert.ok([401,403].includes(
    (await handle(request("save",{headers}),env)).status
   ));
  }

  assert.equal(
   (await handle(request("save",{body:"x".repeat(1025)}),env)).status,
   413
  );

  assert.equal(
   (await handle(request("draft/patch",{body:"x".repeat(4097)}),env)).status,
   413
  );

  assert.equal(
   (await handle(request("save",{body:"[]"}),env)).status,
   400
  );

  assert.equal(
   (await handle(request(),{
    ...env,
    PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET:""
   })).status,
   503
  );

  scope={...session,role:"STAFF"};

  assert.equal((await handle(request(),env)).status,401);

  scope={...session,binding:undefined};

  assert.equal((await handle(request(),env)).status,401);

  scope=session;

  assert.equal(calls,0);

  console.log("PASS: Disabled release, invalid request, ingress, binding and owner scope denied");

  for(const route of routes){

   const r=await handle(request(route),env);

   assert.equal(r.status,200);

   assert.deepEqual(
    await r.json(),
    {success:true,data:{mock:true}}
   );
  }

  assert.equal(calls,9);

  console.log("PASS: Existing signer and Railway verifier - 9/9 routes, tamper and replay denied");

  for(const m of ["redirect","throw"]){

   mode=m;

   const before=calls;
   const r=await handle(request(),env);

   assert.equal(r.status,503);

   assert.equal(
    (await r.json()).error,
    "RECONCILIATION_REQUIRED"
   );

   assert.equal(calls,before+1);
  }

  assert.equal(realFetchCalls,0);

  console.log("PASS: No retry, no real fetch, no production changes");

 }finally{
  globalThis.fetch=originalFetch;
 }
});