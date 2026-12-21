"use strict";
const assert=require("node:assert/strict");
const {createNativeCustomerReadHttps}=require("./nativeCustomerReadHttps.T3R11.cjs");
const scope=Object.freeze({ownerId:"00000000-0000-0000-0000-000000000001",businessId:"00000000-0000-0000-0000-000000000002",branchId:"00000000-0000-0000-0000-000000000003",binding:"a".repeat(64)});
const token="b".repeat(64),query={limit:100,offset:0};
let calls=0,mode="ok";
const rows=[{id:"PAISA-CUS-100001",entity:"CUSTOMER"},{id:"PAISA-CUS-100002",entity:"CUSTOMER"}];
const transport=createNativeCustomerReadHttps({enabled:true,fetchImpl:async(url,init)=>{
 calls++;assert.equal(url,"https://native-api.paisarule.com/native/v1/owner/storage/customers/read?limit=100&offset=0");assert.equal(init.method,"GET");assert.equal(init.redirect,"manual");assert.equal(init.credentials,"omit");assert.equal(init.headers.Authorization,"Bearer "+token);assert.equal(init.body,undefined);
 if(mode==="redirect")return new Response(null,{status:302});
 if(mode==="unauthorized")return Response.json({success:false,error:"SESSION_INVALID"},{status:401});
 if(mode==="secret")return Response.json({success:true,data:[{...rows[0],sessionToken:"private"}]});
 if(mode==="duplicate")return Response.json({success:true,data:[rows[0],rows[0]]});
 return Response.json({success:true,data:rows});
}});
async function check(label,fn,code,count){const before=calls;const r=await fn();assert.equal(r.httpStatus,code);assert.equal(calls-before,count);console.log("PASS: "+label);return r;}
(async()=>{
 await check("disabled client",()=>createNativeCustomerReadHttps({fetchImpl:()=>{throw Error("unexpected network")}}).execute(query,scope,token,()=>scope),503,0);
 await check("invalid query denied",()=>transport.execute({...query,limit:101},scope,token,()=>scope),400,0);
 await check("invalid bearer denied",()=>transport.execute(query,scope,"bad",()=>scope),401,0);
 const result=await check("fixed authenticated GET and two mock records",()=>transport.execute(query,scope,token,()=>scope),200,1);assert.deepEqual(result.body.data,rows);
 await check("scope change denied",()=>transport.execute(query,scope,token,()=>({...scope,binding:"c".repeat(64)})),503,1);
 mode="redirect";await check("redirect denied",()=>transport.execute(query,scope,token,()=>scope),503,1);
 mode="unauthorized";await check("session invalid preserved",()=>transport.execute(query,scope,token,()=>scope),401,1);
 mode="secret";await check("private field denied",()=>transport.execute(query,scope,token,()=>scope),503,1);
 mode="duplicate";await check("duplicate row denied",()=>transport.execute(query,scope,token,()=>scope),503,1);
 console.log("PASS: Offline native client tests complete; no production requests");
})().catch(e=>{console.error(e.message);process.exitCode=1;});
