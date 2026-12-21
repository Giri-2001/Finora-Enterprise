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
 const queued=bridge.readPhoto(mediaId,binding);

 native.onmessage({
  data:JSON.stringify({
   type:"event",
   event:{status:"SESSION_REVOKED",binding}
  })
 });

 reply(sent[1],{httpStatus:200,body});

 assert.equal((await active).httpStatus,401);
 assert.equal((await queued).httpStatus,401);
 assert.equal(sent.length,2);

 console.log("PASS: Revoked active and queued photos denied");

 assert.equal(
  (await bridge.readPhoto(mediaId,binding)).httpStatus,401
 );

 console.log("PASS: Android photo bridge offline tests");

})().catch(e=>{
 console.error(e);
 process.exitCode=1;
});
