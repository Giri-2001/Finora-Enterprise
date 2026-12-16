"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");

const {
  createNativeAccountFlow
}=require("./nativeAccountFlow.cjs");

const {
  createNativeAccountProjection
}=require("./nativeAccountProjection.cjs");

const shell=fs.readFileSync(
  path.join(__dirname,"../windows-cloud/cloudShell.cjs"),
  "utf8"
);

function createFlow(lifetime){

  return createNativeAccountFlow({

    testOnly:true,

    recoveryGrantLifetimeMs:lifetime,

    transport:{

      async execute(){

        throw Error("NETWORK_NOT_EXPECTED");
      }
    }
  });
}

test("Permanent Windows shell uses verified 300-second lifetime",()=>{

  assert.ok(
    shell.includes(
      "recoveryGrantLifetimeMs:300000"
    )
  );

  assert.equal(
    shell.includes(
      "recoveryGrantLifetimeMs:120000"
    ),
    false
  );
});

test("Verified database lifetime is accepted",()=>{

  const flow=createFlow(300000);

  assert.equal(typeof flow.execute,"function");

  flow.clear();
});

test("Lifetime above verified maximum is denied",()=>{

  assert.throws(
    ()=>createFlow(300001),
    /RECOVERY_GRANT_LIFETIME_REQUIRED/
  );
});

test("Zero lifetime is denied",()=>{

  assert.throws(
    ()=>createFlow(0),
    /RECOVERY_GRANT_LIFETIME_REQUIRED/
  );
});

test("Negative lifetime is denied",()=>{

  assert.throws(
    ()=>createFlow(-1),
    /RECOVERY_GRANT_LIFETIME_REQUIRED/
  );
});

test("Fractional lifetime is denied",()=>{

  assert.throws(
    ()=>createFlow(299999.5),
    /RECOVERY_GRANT_LIFETIME_REQUIRED/
  );
});

test("Production account activation remains locked",()=>{

  assert.ok(
    shell.includes(
      "const accountReleaseApproved = false;"
    )
  );

  assert.ok(
    shell.includes("enabled:false")
  );

  assert.throws(

    ()=>createNativeAccountFlow({

      recoveryGrantLifetimeMs:300000,

      transport:{
        async execute(){
          throw Error("NETWORK_NOT_EXPECTED");
        }
      }
    }),

    /ACCOUNT_FLOW_RELEASE_PENDING/
  );
});

test("Verification elapsed time is deducted from local grant lifetime",async()=>{

  const username="synthetic01";
  const email="synthetic@gmail.com";

  const challengeId=
    "11111111-1111-4111-8111-111111111111";

  const authorizationId=
    "22222222-2222-4222-8222-222222222222";

  const flow=createNativeAccountFlow({

    testOnly:true,

    recoveryGrantLifetimeMs:10,

    transport:{

      async execute(operation){

        if(operation==="RECOVERY_REQUEST"){

          return {
            code:200,
            data:{
              status:"ACCEPTED",
              challengeId
            }
          };
        }

        if(operation==="RECOVERY_VERIFY"){

          await new Promise(
            resolve=>setTimeout(resolve,30)
          );

          return {
            code:200,
            data:{
              status:"VERIFIED",
              challengeId,
              authorizationId,
              authorizationToken:"a".repeat(64)
            }
          };
        }

        throw Error("UNEXPECTED_OPERATION");
      }
    }
  });

  await flow.execute(
    "RECOVERY_REQUEST",
    {username,email}
  );

  const result=await flow.execute(

    "RECOVERY_VERIFY",

    {
      username,
      email,
      challengeId,
      code:"123456"
    }
  );

  assert.equal(result.code,503);

  assert.equal(
    result.data.status,
    "RECOVERY_GRANT_EXPIRED"
  );

  flow.clear();
});

test("Projection accepts verified maximum without exposing server token",()=>{

  const projection=createNativeAccountProjection();

  const challengeId=
    "11111111-1111-4111-8111-111111111111";

  const authorizationId=
    "22222222-2222-4222-8222-222222222222";

  const token="a".repeat(64);

  const response=projection.projectRecoveryGrant(

    {
      code:200,
      data:{
        status:"VERIFIED",
        challengeId,
        authorizationId,
        authorizationToken:token
      }
    },

    {
      username:"synthetic01",
      email:"synthetic@gmail.com",
      challengeId
    },

    0,

    300000
  );

  assert.equal(response.code,200);

  assert.equal(
    response.data.status,
    "VERIFIED"
  );

  assert.notEqual(
    response.data.authorizationToken,
    token
  );

  projection.clear();
});