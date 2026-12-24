"use strict";

const assert=require("node:assert/strict");

const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");

const {webcrypto}=require("node:crypto");

const sent=[];

const native={
 postMessage:text=>sent.push(JSON.parse(text))
};

const win={
 isSecureContext:true,
 PaisaruleAndroidNative:native,
 addEventListener:()=>{}
};

win.top=win;

vm.runInNewContext(
 fs.readFileSync(path.join(__dirname,
 "paisarule-android-bridge.R198V57S.js"),"utf8"),
 {
  window:win,
  location:{origin:"https://localhost"},
  document:{
   visibilityState:"visible",
   addEventListener:()=>{}
  },
  crypto:webcrypto,
  setTimeout,
  clearTimeout,
  TextEncoder
 }
);

const bridge=win.paisaruleNativeCustomerPhotos;

const binding="a".repeat(64);

const mediaId="44444444-4444-4444-4444-444444444444";

const body={
 success:true,
 mediaId,
 mimeType:"image/png",
 base64:"iVBORw0KGgo="
};

const reply=(item,result)=>native.onmessage({
 data:JSON.stringify({
  type:"response",id:item.id,result
 })
});

(async()=>{

 assert.equal(
  (await bridge.readPhoto("bad",binding)).httpStatus,400
 );

 assert.equal(
  (await bridge.readPhoto(mediaId,"bad")).httpStatus,400
 );

 assert.equal(sent.length,0);

 console.log("PASS: Invalid media ID and binding denied");

 const p=bridge.readPhoto(mediaId,binding);

 assert.equal(sent[0].operation,"customer.photo");

 assert.equal(
  JSON.stringify(sent[0].input),
  JSON.stringify({mediaId,binding})
 );

 reply(sent[0],{httpStatus:200,body});

 assert.equal((await p).body.base64,body.base64);

 console.log("PASS: Fixed photo bridge and original bytes");

 const active=bridge.readPhoto(mediaId,binding);
 const second=bridge.readPhoto(mediaId,binding);
 const third=bridge.readPhoto(mediaId,binding);
 const queued=bridge.readPhoto(mediaId,binding);

 assert.equal(sent.length,4);
 assert.equal(new Set(
  sent.slice(1).map(item=>item.id)
 ).size,3);

 console.log("PASS: Three parallel photo dispatches");

 native.onmessage({
  data:JSON.stringify({
   type:"event",
   event:{status:"SESSION_REVOKED",binding}
  })
 });

 // All revoked promises must resolve without native replies.
 const revoked=await Promise.all([
  active,second,third,queued
 ]);

 for(const result of revoked){
  assert.equal(result.httpStatus,401);
 }

 assert.equal(sent.length,4);

 // Late responses must not deliver revoked photo bytes.
 reply(sent[3],{httpStatus:200,body});
 reply(sent[1],{httpStatus:200,body});
 reply(sent[2],{httpStatus:200,body});

 assert.equal(sent.length,4);

 console.log("PASS: Immediate revocation of all four requests");
 console.log("PASS: Late out-of-order responses ignored");

 console.log("PASS: Revoked active and queued photos denied");

 assert.equal(
  (await bridge.readPhoto(mediaId,binding)).httpStatus,401
 );

 console.log("PASS: Android photo bridge offline tests");

})().catch(e=>{
 console.error(e);
 process.exitCode=1;
});
