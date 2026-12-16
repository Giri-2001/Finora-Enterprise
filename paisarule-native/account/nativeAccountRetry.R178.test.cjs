"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");

const {
  createNativeAccountFlow
}=require("./nativeAccountFlow.cjs");

const {
  createNativeAccountProjection
}=require("./nativeAccountProjection.cjs");

const username="synthetic01";
const email="synthetic@gmail.com";

const challenge="11111111-1111-4111-8111-111111111111";
const grant="22222222-2222-4222-8222-222222222222";

const token="a".repeat(64);

function fixture(outcomes,lifetime=120000) {

  let resetCalls=0;

  const responses=[...outcomes];

  const flow=createNativeAccountFlow({

    testOnly:true,

    recoveryGrantLifetimeMs:lifetime,

    transport:{

      async execute(operation,input) {

        if (operation==="RECOVERY_REQUEST") {

          return {
            code:200,
            data:{
              status:"ACCEPTED",
              challengeId:challenge
            }
          };
        }

        if (operation==="RECOVERY_VERIFY") {

          return {
            code:200,
            data:{
              status:"VERIFIED",
              challengeId:challenge,
              authorizationId:grant,
              authorizationToken:token
            }
          };
        }

        if (operation==="RECOVERY_RESET") {

          resetCalls++;

          assert.equal(
            input.authorizationToken,
            token
          );

          const outcome=responses.shift();

          if (outcome instanceof Error) {
            throw outcome;
          }

          if (typeof outcome==="function") {
            return outcome();
          }

          return outcome;
        }

        throw Error("UNEXPECTED_OPERATION");
      }
    }
  });

  async function verify() {

    await flow.execute(
      "RECOVERY_REQUEST",
      {username,email}
    );

    const response=await flow.execute(

      "RECOVERY_VERIFY",

      {
        username,
        email,
        challengeId:challenge,
        code:"123456"
      }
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

    return {

      username,
      email,
      challengeId:challenge,
      authorizationId:grant,

      authorizationToken:
        response.data.authorizationToken,

      newPassword:"Synthetic123!",
      confirmPassword:"Synthetic123!"
    };
  }

  return {

    flow,

    verify,

    calls:()=>resetCalls,

    reset:input=>flow.execute(
      "RECOVERY_RESET",
      input
    )
  };
}

for (const status of [
  "PASSWORD_REUSED",
  "INVALID_PASSWORD"
]) {

  test(
    status+" permits manual correction then successful reset",
    async()=>{

      const f=fixture([

        {code:200,data:{status}},

        {
          code:200,
          data:{status:"RESET"}
        }
      ]);

      const input=await f.verify();

      const first=await f.reset(input);

      assert.equal(first.data.status,status);

      assert.equal(f.calls(),1);

      const corrected={

        ...input,

        newPassword:"DifferentPassword123!",

        confirmPassword:"DifferentPassword123!"
      };

      const second=await f.reset(corrected);

      assert.equal(second.data.status,"RESET");

      assert.equal(f.calls(),2);

      const duplicate=await f.reset(corrected);

      assert.equal(duplicate.data.success,false);

      assert.equal(f.calls(),2);
    }
  );
}

for (const response of [

  {code:200,data:{status:"INVALID"}},

  {code:200,data:{status:"UNKNOWN"}},

  {code:429,data:{status:"RATE_LIMITED"}},

  {code:503,data:{status:"UNAVAILABLE"}},

  null,

  new Error("SYNTHETIC_NETWORK_FAILURE")

]) {

  test(
    "Uncertain or terminal result clears authorization: "+
    String(response?.data?.status || response),

    async()=>{

      const f=fixture([response]);

      const input=await f.verify();

      await f.reset(input);

      const second=await f.reset(input);

      assert.equal(second.data.success,false);

      assert.equal(f.calls(),1);
    }
  );
}

test("Concurrent reset cannot submit twice",async()=>{

  let finish;

  const f=fixture([

    ()=>new Promise(resolve=>{

      finish=()=>resolve({

        code:200,

        data:{status:"PASSWORD_REUSED"}
      });
    })
  ]);

  const input=await f.verify();

  const first=f.reset(input);

  const duplicate=await f.reset(input);

  assert.equal(duplicate.code,409);

  assert.equal(f.calls(),1);

  finish();

  await first;
});

test("Navigation invalidation prevents retry",async()=>{

  let finish;

  const f=fixture([

    ()=>new Promise(resolve=>{

      finish=()=>resolve({

        code:200,

        data:{status:"PASSWORD_REUSED"}
      });
    })
  ]);

  const input=await f.verify();

  const pending=f.reset(input);

  f.flow.clear();

  finish();

  await pending;

  const retry=await f.reset(input);

  assert.equal(retry.data.success,false);

  assert.equal(f.calls(),1);
});

test("Retry cannot extend original authorization expiry",async()=>{

  const f=fixture([

    {
      code:200,
      data:{status:"PASSWORD_REUSED"}
    }

  ],1000);

  const input=await f.verify();

  const first=await f.reset(input);

  assert.equal(
    first.data.status,
    "PASSWORD_REUSED"
  );

  await new Promise(
    resolve=>setTimeout(resolve,1100)
  );

  const retry=await f.reset(input);

  assert.equal(retry.data.success,false);

  assert.equal(f.calls(),1);
});

test("Private reset authorization is never returned",async()=>{

  const f=fixture([

    {
      code:200,

      data:{

        status:"PASSWORD_REUSED",

        authorizationToken:token
      }
    }
  ]);

  const input=await f.verify();

  const response=await f.reset(input);

  assert.deepEqual(
    response.data,
    {status:"PASSWORD_REUSED"}
  );

  assert.equal(
    JSON.stringify(response).includes(token),
    false
  );
});