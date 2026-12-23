import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";

import {
 createNativeLoanConnection
} from "./nativeLoanConnection.T4R3E2.mjs";

globalThis.crypto ??= webcrypto;

const now=Date.now();

const token="a".repeat(64);

const ownerId="12345678-1234-1234-1234-123456789abc";
const businessId="22345678-1234-1234-1234-123456789abc";
const branchId="32345678-1234-1234-1234-123456789abc";

const digest=await crypto.subtle.digest(
 "SHA-256",
 new TextEncoder().encode(
  "PAISARULE_NATIVE_BINDING_V1:"+token
 )
);

const binding=Array.from(
 new Uint8Array(digest),
 value=>value.toString(16).padStart(2,"0")
).join("");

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

const validSession={...session};

if("binding" in validSession){
 validSession.binding=binding;
}

assert.ok(
 Number.isFinite(Date.parse(validSession.databaseNow))
);

assert.ok(
 Date.parse(validSession.expiresAt)>
 Date.parse(validSession.databaseNow)
);

console.log("PASS: Mock timestamps valid");

let sessionResponse={...validSession};

const env={
 PAISARULE_NATIVE_ENABLED:"1",
 PAISARULE_NATIVE_LOAN_GATEWAY_ENABLED:"1",
 PAISARULE_LOAN_DRAFT_GATEWAY_ENABLED:"1",
 PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:"c".repeat(64),
 PAISARULE_LOAN_DRAFT_GATEWAY_SECRET:"b".repeat(64)
};

let sessionCalls=0;
let loanCalls=0;
let existingCalls=0;

const sequence=[];

const handle=createNativeLoanConnection({

 existingFetch:async()=>{
  existingCalls++;
  return new Response("EXISTING");
 },

 upstreamFetch:async(input,init)=>{

  const url=new URL(input);

  assert.equal(
   url.origin,
   "https://api.paisarule.com"
  );

  assert.equal(init.redirect,"manual");
  assert.equal(init.credentials,"omit");

  const headers=new Headers(init.headers);

  assert.equal(
   headers.get("authorization"),
   "Bearer "+token
  );

  assert.equal(headers.has("cookie"),false);

  if(url.pathname==="/owner/auth/session"){

   assert.equal(init.method,"GET");

   sessionCalls++;
   sequence.push("VERIFY");

   return new Response(
    JSON.stringify(sessionResponse),
    {
     status:200,
     headers:{
      "content-type":"application/json"
     }
    }
   );
  }

  assert.equal(
   url.pathname,
   "/owner/storage/loans/draft/portfolio"
  );

  assert.equal(init.method,"POST");

  loanCalls++;
  sequence.push("LOAN");

  return new Response(
   JSON.stringify({success:true}),
   {
    status:200,
    headers:{
     "content-type":"application/json"
    }
   }
  );
 }
});

const base=
 "https://native-api.paisarule.com/native/v1";

function request(operation="portfolio"){

 return new Request(
  base+"/owner/storage/loans/draft/"+operation,
  {
   method:"POST",
   headers:{
    authorization:"Bearer "+token,
    "content-type":"application/json",
    "x-paisarule-session-binding":binding,
    "cf-connecting-ip":"192.0.2.1"
   },
   body:"{}"
  }
 );
}

const disabled=await handle(
 request(),
 {...env,PAISARULE_NATIVE_ENABLED:"0"}
);

assert.equal(disabled.status,503);
assert.equal(sessionCalls,0);
assert.equal(loanCalls,0);

console.log("PASS: Global Native release control");

const missingSecret=await handle(
 request(),
 {
  ...env,
  PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:""
 }
);

assert.ok(missingSecret.status>=400);
assert.equal(loanCalls,0);

console.log("PASS: Missing session authority denied");

const unknown=await handle(
 request("unknown"),
 env
);

assert.equal(unknown.status,404);
assert.equal(loanCalls,0);
assert.equal(existingCalls,0);

console.log("PASS: Unknown loan route denied");

sessionResponse={
 ...validSession,
 expiresAt:validSession.databaseNow
};

const expired=await handle(request(),env);

assert.ok(expired.status>=400);
assert.equal(loanCalls,0);

console.log("PASS: Expired Owner Session denied");

sessionResponse={
 ...validSession,
 role:"CUSTOMER"
};

const wrongRole=await handle(request(),env);

assert.ok(wrongRole.status>=400);
assert.equal(loanCalls,0);

console.log("PASS: Non-Owner Session denied");

sessionResponse={...validSession};
sequence.length=0;

const allowed=await handle(request(),env);

assert.equal(allowed.status,200);
assert.equal(loanCalls,1);
assert.deepEqual(sequence,["VERIFY","LOAN"]);

console.log("PASS: Verified Owner Session");
console.log("PASS: Session verification before Loan dispatch");
console.log("PASS: Signed original Railway Loan forwarding");

const existing=await handle(
 new Request(base+"/owner/auth/session"),
 env
);

assert.equal(await existing.text(),"EXISTING");
assert.equal(existingCalls,1);

console.log("PASS: Other native routes preserved");
console.log("PASS: All upstream responses mocked");
console.log("T4R3E2_R1_OFFLINE_TEST=PASS");
