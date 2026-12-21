import assert from "node:assert/strict";
import {test} from "node:test";
import {createHash} from "node:crypto";

test("R37E Native Customer Media connection",async()=>{

 const previousFetch=globalThis.fetch;

 let realFetchCalls=0;

 globalThis.fetch=()=>{
  realFetchCalls++;
  throw Error("NETWORK_FORBIDDEN");
 };

 try{

  const {
   createNativeCustomerMediaConnection
  }=await import(
   "./nativeCustomerMediaConnection.T3R37E.mjs"
  );

  const {
   createSignedMediaRequest,
   createMediaAuthenticationAdapter
  }=await import(
   "../../paisarule-api/paisaruleSignedMediaRequest.D521.mjs"
  );

  const TOKEN="12".repeat(32);
  const SECRET="ab".repeat(32);
  const authorization="Bearer "+TOKEN;

  const hash=x=>createHash("sha256")
   .update(x).digest("hex");

  const binding=hash(
   "PAISARULE_NATIVE_BINDING_V1:"+TOKEN
  );

  const ownerId="12345678-1234-1234-1234-123456789abc";
  const businessId="22345678-1234-1234-1234-123456789abc";
  const branchId="32345678-1234-1234-1234-123456789abc";
  const mediaId="42345678-1234-1234-1234-123456789abc";
  const draftId="52345678-1234-1234-1234-123456789abc";

  const env={
   PAISARULE_NATIVE_ENABLED:"1",
   PAISARULE_NATIVE_CUSTOMER_WRITE_RELEASE_APPROVED:"1",
   PAISARULE_NATIVE_CUSTOMER_MEDIA_RELEASE_APPROVED:"1",
   PAISARULE_CUSTOMER_MEDIA_GATEWAY_SECRET:SECRET,
   PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:"cd".repeat(32)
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

  const bytes=new Uint8Array([
   0,255,16,128,10,240,3,120
  ]);

  const json='{"mock":true}';

  const sha=hash(bytes);

  const prefix="/owner/storage/customers/media/";

  const routes=[
   "start","status","part","finish","replace"
  ];

  const nonces=new Set();

  const verifier=createSignedMediaRequest({
   secretHex:SECRET
  });

  const authentication=createMediaAuthenticationAdapter({

   verifier,

   async admitNonce({nonce}){

    if(nonces.has(nonce))return false;

    nonces.add(nonce);

    return true;
   },

   async authenticateOwner(auth){

    if(auth!==authorization)return null;

    return {
     role:"OWNER",
     authority:{ownerId,businessId,branchId}
    };
   }
  });

  let writes=0;
  let sequence=[];
  let mode="valid";
  let verificationCount=0;

  const handle=createNativeCustomerMediaConnection({

   existingFetch:async()=>new Response("EXISTING"),

   upstreamFetch:async(input,init)=>{

    const url=new URL(input);

    assert.equal(url.origin,"https://api.paisarule.com");
    assert.equal(init.redirect,"manual");

    const h=new Headers(init.headers);

    assert.equal(
     h.get("authorization"),
     authorization
    );

    if(url.pathname==="/owner/auth/session"){

     assert.equal(init.method,"GET");

     sequence.push("VERIFY");

     verificationCount++;

     if(mode==="revoked"&&verificationCount===2){

      return Response.json({
       success:false,
       error:"SESSION_INVALID"
      },{status:401});
     }

     if(mode==="scope-changed"&&verificationCount===2){

      return Response.json({
       ...session,
       branchId:ownerId
      });
     }

     return Response.json(session);
    }

    const operation=url.pathname.slice(prefix.length);

    assert.ok(routes.includes(operation));

    assert.equal(init.method,"POST");
    assert.equal(h.has("cookie"),false);
    assert.equal(h.has("origin"),false);

    writes++;
    sequence.push("MEDIA");

    const raw=Buffer.from(init.body);

    if(operation==="part"){

     assert.deepEqual(
      raw,
      Buffer.from(bytes)
     );

    }else{

     assert.equal(raw.toString(),json);
    }

    const signed={
     method:"POST",
     route:url.pathname,
     authorization,
     timestamp:Number(
      h.get("x-paisarule-signed-timestamp")
     ),
     nonce:h.get("x-paisarule-signed-nonce"),
     bodySha256:h.get(
      "x-paisarule-signed-body-sha256"
     ),
     part:operation==="part"?{
      mediaId:h.get("x-paisarule-media-id"),
      draftId:h.get("x-paisarule-draft-id"),
      partNumber:Number(
       h.get("x-paisarule-media-part-number")
      ),
      sha256:h.get("x-paisarule-part-sha256")
     }:null
    };

    const signature=h.get(
     "x-paisarule-signed-signature"
    );

    assert.equal(signed.bodySha256,hash(raw));

    assert.equal(
     await authentication.authenticate({
      ...signed,
      bodySha256:"00".repeat(32)
     },signature),
     null
    );

    const identity=await authentication.authenticate(
     signed,signature
    );

    assert.equal(identity.role,"OWNER");

    assert.equal(
     await authentication.authenticate(signed,signature),
     null
    );

    if(mode==="redirect"){

     return new Response(null,{
      status:302,
      headers:{Location:"https://invalid.example"}
     });
    }

    return Response.json({
     success:true,
     mock:true
    });
   }
  });

  function makeRequest(operation="start",options={}){

   const isPart=operation==="part";

   const headers={
    Authorization:authorization,
    "X-Paisarule-Session-Binding":binding,
    "CF-Connecting-IP":"192.0.2.1",
    "Content-Type":isPart
     ?"application/octet-stream"
     :"application/json"
   };

   if(isPart){

    Object.assign(headers,{
     "X-Paisarule-Media-Id":mediaId,
     "X-Paisarule-Draft-Id":draftId,
     "X-Paisarule-Media-Part-Number":"1",
     "X-Paisarule-Part-Sha256":sha
    });
   }

   Object.assign(headers,options.headers||{});

   const r=new Request(
    "https://native-api.paisarule.com/native/v1"+
    prefix+operation,
    {
     method:"POST",
     headers,
     body:options.body??(isPart?bytes:json)
    }
   );

   if(!options.noIngress){

    Object.defineProperty(r,"cf",{
     value:{colo:"TST"}
    });
   }

   return r;
  }

  assert.equal(
   await (await handle(
    makeRequest("original"),env
   )).text(),
   "EXISTING"
  );

  assert.equal(
   (await handle(makeRequest(),{})).status,
   403
  );

  assert.equal(
   (await handle(
    makeRequest("start",{noIngress:true}),env
   )).status,
   403
  );

  assert.equal(
   (await handle(makeRequest("start",{
    headers:{Cookie:"a=b"}
   }),env)).status,
   403
  );

  assert.equal(
   (await handle(makeRequest("start",{
    headers:{"X-Paisarule-Session-Binding":"00".repeat(32)}
   }),env)).status,
   401
  );

  assert.equal(
   (await handle(makeRequest("part",{
    headers:{"X-Paisarule-Media-Part-Number":"0"}
   }),env)).status,
   400
  );

  assert.equal(
   (await handle(makeRequest("part",{
    headers:{"X-Paisarule-Part-Sha256":"00".repeat(32)}
   }),env)).status,
   400
  );

  assert.equal(
   (await handle(makeRequest("part",{
    body:new Uint8Array(5242881)
   }),env)).status,
   413
  );

  assert.equal(writes,0);

  console.log("PASS: Disabled release and invalid requests denied");
  console.log("PASS: Invalid media metadata and oversized part denied");
  console.log("PASS: Incorrect original photo hash denied");

  for(const failure of ["revoked","scope-changed"]){

   mode=failure;
   verificationCount=0;

   const result=await handle(
    makeRequest("part"),env
   );

   assert.equal(result.status,401);
   assert.equal(writes,0);

   console.log("PASS: Write denied - "+failure);
  }

  mode="valid";

  for(const route of routes){

   sequence=[];

   const result=await handle(
    makeRequest(route),env
   );

   assert.equal(result.status,200);

   assert.deepEqual(sequence,[
    "VERIFY","VERIFY","MEDIA"
   ]);

   console.log("PASS: Signed media route - "+route);
  }

  assert.equal(writes,5);

  mode="redirect";

  assert.equal(
   (await handle(makeRequest(),env)).status,
   503
  );

  assert.equal(writes,6);

  assert.equal(realFetchCalls,0);

  console.log("PASS: Original binary bytes preserved");
  console.log("PASS: API media verifier and replay protection");
  console.log("PASS: No automatic retry");
  console.log("PASS: No real production fetch");

 }finally{

  globalThis.fetch=previousFetch;
 }
});