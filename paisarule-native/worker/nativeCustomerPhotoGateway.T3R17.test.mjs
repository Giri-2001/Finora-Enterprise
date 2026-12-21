import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createNativeCustomerPhotoGateway} from "./nativeCustomerPhotoGateway.T3R17.mjs";

const token="a".repeat(64);

const digest=s=>createHash("sha256").update(s+token).digest("hex");

const binding=digest("PAISARULE_NATIVE_BINDING_V1:");
const protocolBinding=digest("PAISARULE_BROWSER_BINDING_V1:");

const scope={
 role:"OWNER",
 ownerId:"11111111-1111-1111-1111-111111111111",
 businessId:"22222222-2222-2222-2222-222222222222",
 branchId:"33333333-3333-3333-3333-333333333333"
};

const id="44444444-4444-4444-4444-444444444444";

const bytes=Uint8Array.from([137,80,78,71,13,10,26,10]);

const key=[
 "customers",scope.ownerId,scope.businessId,
 scope.branchId,id,"original"
].join("/");

const metadata={key,size:bytes.length,etag:"etag",version:"1"};

const env={
 PAISARULE_NATIVE_ENABLED:"1",
 PAISARULE_NATIVE_CUSTOMER_PHOTO_RELEASE_APPROVED:"1",
 PAISARULE_CUSTOMER_MEDIA:{
  head:async(k)=>{
   assert.equal(k,key);
   return metadata;
  },
  get:async(k,o)=>{
   assert.equal(k,key);
   assert.equal(o.onlyIf.etagMatches,"etag");

   return {
    ...metadata,
    body:new Response(bytes).body,
    arrayBuffer:async()=>bytes.buffer
   };
  }
 }
};

let verify=0,authorize=0,mode="ok";

const gateway=createNativeCustomerPhotoGateway({

 existingFetch:async()=>new Response("existing",{status:202}),

 verifyNativeSession:async({authorization})=>{

  assert.equal(authorization,"Bearer "+token);

  verify++;

  if(mode==="revoked"&&verify===2)return null;

  return {
   ...scope,
   success:true,
   status:"OWNER_SESSION_VALID",
   binding,
   databaseNow:"2026-12-19T00:00:00Z",
   expiresAt:"2026-12-19T01:00:00Z"
  };
 },

 authorizeMediaRead:async(input)=>{

  authorize++;

  assert.equal(input.binding,protocolBinding);
  assert.equal(input.authorization,"Bearer "+token);
  assert.deepEqual(input.scope,scope);

  return {
   ...scope,
   allowed:mode!=="denied",
   customerCommitted:true,
   status:"VERIFIED",
   mediaId:id,
   objectKey:key,
   originalBytes:bytes.length,
   sha256:"f".repeat(64)
  };
 }
});

const base="https://native-api.paisarule.com/native/v1/owner/storage/customers/media/original/"+id;

function req(url=base,extra={},method="GET",cf=true){

 const r=new Request(url,{
  method,
  headers:{
   Authorization:"Bearer "+token,
   "X-Paisarule-Session-Binding":binding,
   "CF-Connecting-IP":"192.0.2.1",
   ...extra
  }
 });

 if(cf)Object.defineProperty(r,"cf",{value:{colo:"BOM"}});

 return r;
}

async function check(label,request,e,status,v=0,a=0){

 verify=authorize=0;

 const r=await gateway(request,e);

 assert.equal(r.status,status);
 assert.equal(verify,v);
 assert.equal(authorize,a);

 console.log("PASS: "+label);

 return r;
}

await check("other routes unchanged",
 req("https://native-api.paisarule.com/native/v1/owner/settings/profile"),env,202);

await check("release disabled",req(),{},503);

await check("write denied",req(base,{},"POST"),env,405);

await check("external cookie denied",req(base,{Cookie:"x=1"}),env,403);

await check("missing ingress denied",req(base,{},"GET",false),env,403);

await check("binding mismatch denied",
 req(base,{"X-Paisarule-Session-Binding":"b".repeat(64)}),env,401);

await check("arbitrary query denied",req(base+"?other=1"),env,400);

await check("missing bucket denied",req(),
 {...env,PAISARULE_CUSTOMER_MEDIA:undefined},503);

const good=await check("verified original photo read",req(),env,200,2,2);

assert.equal(good.headers.get("content-type"),"image/png");
assert.equal(good.headers.get("vary"),"Authorization");
assert.deepEqual(new Uint8Array(await good.arrayBuffer()),bytes);

mode="denied";

await check("unauthorized photo denied",req(),env,404,1,1);

mode="revoked";

await check("session revoked before delivery denied",req(),env,401,2,1);

console.log("PASS: Native photo adapter offline only; no production requests");
