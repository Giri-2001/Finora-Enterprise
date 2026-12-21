import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {createNativeCustomerReadGateway} from "./nativeCustomerReadGateway.T3R10.mjs";
const token = "a".repeat(64), key = "b".repeat(64);
const env={PAISARULE_NATIVE_ENABLED:"1",PAISARULE_NATIVE_CUSTOMER_READ_RELEASE_APPROVED:"1",PAISARULE_CUSTOMER_GATEWAY_SECRET:key};
const base="https://native-api.paisarule.com/native/v1/owner/storage/customers/read";
const query="?limit=100&offset=0";
const rows=[{id:"PAISA-CUS-100001",entity:"CUSTOMER"},{id:"PAISA-CUS-100002",entity:"CUSTOMER"}];
let calls=0, mode="ok";
const router=createNativeCustomerReadGateway({existingFetch:async()=>new Response("existing",{status:202}),now:()=>1234567890123,upstreamFetch:async(url,init)=>{
  calls++;
  const target=new URL(url).pathname+new URL(url).search, h=new Headers(init.headers);
  assert.equal(new URL(url).origin,"https://api.paisarule.com");
  assert.equal(target,"/owner/storage/customers/read"+query);
  assert.equal(init.method,"GET");
  assert.equal(init.redirect,"manual");
  assert.equal(h.get("authorization"),"Bearer "+token);
  assert.equal(h.get("x-paisarule-customer-signature"),createHmac("sha256",Buffer.from(key,"hex")).update(JSON.stringify(["PAISARULE_CUSTOMER_READ_GATEWAY_V1","GET",target,h.get("authorization"),h.get("x-paisarule-customer-time"),h.get("x-paisarule-customer-nonce")])).digest("hex"));
  if(mode==="redirect")return new Response(null,{status:302,headers:{Location:"https://example.invalid"}});
  if(mode==="unauthorized")return Response.json({success:false,error:"SESSION_INVALID"},{status:401});
  if(mode==="duplicate")return Response.json({success:true,data:[rows[0],rows[0]]});
  return Response.json({success:true,data:rows});
}});
function req(suffix=query,extra={},method="GET",cf=true) {
  const r=new Request(base+suffix,{method,headers:{Authorization:"Bearer "+token,"CF-Connecting-IP":"192.0.2.1",...extra}});
  if(cf)Object.defineProperty(r,"cf",{value:{colo:"BOM"}});
  return r;
}
async function status(label,request,e,expected,expectedCalls=0){const before=calls;const r=await router(request,e);assert.equal(r.status,expected);assert.equal(calls-before,expectedCalls);console.log("PASS: "+label);return r}
await status("non-customer route preserved",new Request("https://native-api.paisarule.com/native/v1/owner/settings/business"),env,202);
await status("release disabled by default",req(),{},503);
await status("POST denied",req(query,{},"POST"),env,405);
await status("browser cookie denied",req(query,{Cookie:"test=1"}),env,403);
await status("forged signature denied",req(query,{"X-Paisarule-Customer-Signature":"a"}),env,403);
await status("missing Cloudflare ingress denied",req(query,{},"GET",false),env,403);
await status("invalid bearer denied",req(query,{Authorization:"invalid"}),env,401);
await status("duplicate query denied",req("?limit=100&limit=1&offset=0"),env,400);
await status("page size bound",req("?limit=101&offset=0"),env,400);
await status("missing secret fail closed",req(),{...env,PAISARULE_CUSTOMER_GATEWAY_SECRET:""},503);
const good=await status("signed Customer Read and two mock rows",req(),env,200,1);
assert.deepEqual((await good.json()).data,rows);
assert.equal(good.headers.get("cache-control"),"private, no-store");
mode="redirect";await status("upstream redirect denied",req(),env,503,1);
mode="unauthorized";await status("session rejection preserved",req(),env,401,1);
mode="duplicate";await status("duplicate response records denied",req(),env,503,1);
console.log("PASS: Offline tests complete; no production requests");
