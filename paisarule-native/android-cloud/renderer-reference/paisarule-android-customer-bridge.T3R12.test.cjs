"use strict";
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const vm=require("node:vm");
const {webcrypto}=require("node:crypto");
const source=readFileSync(join(__dirname,"paisarule-android-bridge.R198V57S.js"),"utf8");
const sent=[];
const native={postMessage:text=>sent.push(JSON.parse(text))};
const win={isSecureContext:true,PaisaruleAndroidNative:native,addEventListener:()=>{}};
win.top=win;
const document={visibilityState:"visible",addEventListener:()=>{}};
const ctx={window:win,location:{origin:"https://localhost"},document,crypto:webcrypto,setTimeout,clearTimeout,TextEncoder};
vm.runInNewContext(source,ctx);
const bridge=win.paisaruleNativeCustomers;
const binding="a".repeat(64), q={limit:100,offset:0};
const rows=[{id:"PAISA-CUS-100001",entity:"CUSTOMER"},{id:"PAISA-CUS-100002",entity:"CUSTOMER"}];
function reply(item,result){native.onmessage({data:JSON.stringify({type:"response",id:item.id,result})})}
function revoke(){native.onmessage({data:JSON.stringify({type:"event",event:{status:"SESSION_REVOKED",binding}})})}
(async()=>{
 assert.equal(typeof bridge.read,"function");assert.equal(typeof bridge.write,"function");assert.equal(typeof bridge.requestLoan,"function");assert.equal(Object.keys(bridge).sort().join(","),"read,requestLoan,write");console.log("PASS: exact Customer and Loan bridge methods");
 let result=await bridge.read({...q,limit:101},binding);assert.equal(result.httpStatus,400);assert.equal(sent.length,0);console.log("PASS: invalid pagination denied");
 result=await bridge.read({...q,path:"/other"},binding);assert.equal(result.httpStatus,400);assert.equal(sent.length,0);console.log("PASS: arbitrary route denied");
 result=await bridge.read(q,"bad");assert.equal(result.httpStatus,400);assert.equal(sent.length,0);console.log("PASS: invalid binding denied");
 const p=bridge.read(q,binding);assert.equal(sent[0].operation,"customer.read");assert.equal(JSON.stringify(sent[0].input),JSON.stringify({query:q,binding}));reply(sent[0],{httpStatus:200,body:{success:true,data:rows}});result=await p;assert.equal(result.httpStatus,200);assert.equal(result.body.data.length,2);console.log("PASS: fixed read and two mock rows");
 const settings=win.paisaruleNativeSettings.read("BUSINESS",binding);assert.equal(sent[1].operation,"settings.read");reply(sent[1],{httpStatus:200,body:{success:true,data:{}}});assert.equal((await settings).httpStatus,200);console.log("PASS: existing Settings path preserved");
 const active=bridge.read(q,binding);const queued=bridge.read(q,binding);assert.equal(sent.length,3);revoke();reply(sent[2],{httpStatus:200,body:{success:true,data:rows}});assert.equal((await active).httpStatus,401);assert.equal((await queued).httpStatus,401);assert.equal(sent.length,3);console.log("PASS: active and queued revoked reads rejected");
 result=await bridge.read(q,binding);assert.equal(result.httpStatus,401);assert.equal(sent.length,3);console.log("PASS: revoked binding not reused");
 const other={...win,top:null,PaisaruleAndroidNative:{postMessage:()=>{throw Error("unexpected")}}};other.top=other;delete other.paisaruleNativeCustomers;
 vm.runInNewContext(source,{...ctx,window:other,location:{origin:"https://example.invalid"}});
 assert.equal(other.paisaruleNativeCustomers,undefined);console.log("PASS: foreign origin bridge denied");
 console.log("PASS: Android JavaScript bridge offline tests; no network");
})().catch(error=>{console.error(error);process.exitCode=1;});
