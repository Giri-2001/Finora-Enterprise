"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");

const {
  createAccountHttps,
  isProductionRecoveryTransport
}=require("./nativeAccountHttps.cjs");

const {
  createNativeAccountFlow
}=require("./nativeAccountFlow.cjs");

const source=fs.readFileSync(

  path.join(
    __dirname,
    "../windows-cloud/cloudShell.cjs"
  ),

  "utf8"
);

function construct(approved){

  const start=source.indexOf(
    "const accountReleaseApproved = true;"
  );

  const end=source.indexOf(
    "const accountMounted = mountNativeAccountIpc",
    start
  );

  assert.ok(start>=0);
  assert.ok(end>start);

  assert.equal(typeof approved,"boolean");

  assert.equal(
    [...source.matchAll(
      /const accountReleaseApproved\s*=\s*(?:true|false);/g
    )].length,
    1
  );

  const block=source.slice(start,end).replace(

    "const accountReleaseApproved = true;",

    "const accountReleaseApproved = "+approved+";"
  );

  const context=vm.createContext({

    createAccountHttps,

    require(name){

      assert.equal(
        name,
        "../account/nativeAccountFlow.cjs"
      );

      return {createNativeAccountFlow};
    }
  });

  return vm.runInContext(

    block+
    "\n({accountTransport,accountFlow});",

    context
  );
}

test("Single permanent release control enables Recovery only",()=>{

  assert.equal(

    [...source.matchAll(
      /const accountReleaseApproved\s*=\s*true;/g
    )].length,

    1
  );
});

test("Disabled transport has no production authority",()=>{

  const mounted=construct(false);

  assert.equal(

    isProductionRecoveryTransport(
      mounted.accountTransport
    ),

    false
  );
});

test("Disabled branch cannot send Recovery requests",async()=>{

  const mounted=construct(false);

  const response=await mounted.accountTransport.execute(
    "RECOVERY_REQUEST",{}
  );

  assert.equal(response.code,503);

  assert.equal(
    response.data.status,
    "ACCOUNT_TRANSPORT_DISABLED"
  );
});

test("Approved branch constructs genuine production transport",()=>{

  const mounted=construct(true);

  assert.equal(

    isProductionRecoveryTransport(
      mounted.accountTransport
    ),

    true
  );
});

test("Approved branch constructs genuine production Flow",()=>{

  const mounted=construct(true);

  assert.equal(
    typeof mounted.accountFlow.execute,
    "function"
  );

  assert.equal(
    typeof mounted.accountFlow.clear,
    "function"
  );

  mounted.accountFlow.clear();
});

test("Approved branch keeps all registration operations locked",async()=>{

  const mounted=construct(true);

  for(const operation of [

    "REGISTRATION_USERNAME",
    "REGISTRATION_INTENT",
    "REGISTRATION_SEND",
    "REGISTRATION_VERIFY",
    "REGISTRATION_SUBMIT",
    "REGISTRATION_AUTOMATIC_SUBMIT"

  ]){

    const response=await mounted.accountFlow.execute(
      operation,{}
    );

    assert.equal(response.code,503);

    assert.equal(
      response.data.status,
      "REGISTRATION_RELEASE_PENDING"
    );
  }
});

test("Approved branch cannot verify OTP without challenge",async()=>{

  const mounted=construct(true);

  const response=await mounted.accountFlow.execute(
    "RECOVERY_VERIFY",{}
  );

  assert.equal(response.code,403);

  assert.equal(
    response.data.status,
    "RECOVERY_CONTEXT_REQUIRED"
  );
});

test("Signed-out session authority preserved",()=>{

  assert.match(

    source,

    /accountReleaseApproved\s*&&\s*typeof client\.canStartAccountOperation/
  );

  assert.match(

    source,

    /client\.canStartAccountOperation\(\)\s*===\s*true/
  );
});

test("Mutual operation lease preserved",()=>{

  assert.match(

    source,

    /acquireAccountOperation:\s*\(\)=>\s*client\.tryAcquireAccountOperation\(\)/
  );
});

test("Original mount and verified expiry contracts preserved",()=>{

  assert.ok(
    source.includes(
      "const accountFlow = createNativeAccountFlow("
    )
  );

  assert.ok(
    source.includes("integratedFlow:accountFlow")
  );

  assert.ok(
    source.includes("enabled:false")
  );

  assert.equal(

    [...source.matchAll(
      /recoveryGrantLifetimeMs:300000/g
    )].length,

    1
  );
});