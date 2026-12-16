"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

const {

  createAccountHttps,

  prepareRequest

} = require("./nativeAccountHttps.cjs");

const email = "synthetic@example.invalid";

const gmail = "synthetic@gmail.com";

const token = "a".repeat(64);

const id = randomUUID();

const recovery = {

  username:"synthetic01",

  email:gmail
};

const registration = {

  registrationIntentId:id,

  email:gmail
};

function json(data,status=200) {

  return new Response(

    JSON.stringify(data),

    {

      status,

      headers:{

        "Content-Type":"application/json"
      }
    }
  );
}

test("Disabled transport performs no request",async() => {

  const client = createAccountHttps();

  const result = await client.execute(

    "RECOVERY_REQUEST",recovery
  );

  assert.equal(

    result.data.status,

    "ACCOUNT_TRANSPORT_DISABLED"
  );
});

test("Unapproved production activation denied",() => {

  assert.throws(() =>

    createAccountHttps({

      enabled:true,

      production:true
    }),

    /ACCOUNT_GATEWAY_RELEASE_PENDING/
  );
});

test("Production mock override denied",() => {

  assert.throws(() =>

    createAccountHttps({

      enabled:true,

      production:true,

      fetchImpl:async()=>{}
    }),

    /PRODUCTION_TRANSPORT_OVERRIDE_DENIED/
  );
});

test("Conflicting modes denied",() => {

  assert.throws(() =>

    createAccountHttps({

      production:true,

      testOnly:true
    }),

    /CONFLICTING_ACCOUNT_MODES/
  );
});

test("Recovery request uses fixed HTTPS route",() => {

  const request = prepareRequest(

    "RECOVERY_REQUEST",

    recovery
  );

  assert.equal(

    request.url,

    "https://native-api.paisarule.com/native/v1/owner/auth/recovery/request"
  );

  assert.equal(request.method,"POST");

  assert.equal(

    request.headers.Authorization,

    undefined
  );
});

test("Recovery verify preserves challenge and OTP",() => {

  const request = prepareRequest(

    "RECOVERY_VERIFY",

    {

      ...recovery,

      challengeId:id,

      code:"123456"
    }
  );

  assert.equal(

    JSON.parse(request.body).challengeId,id
  );
});

test("Invalid OTP denied",() => {

  assert.throws(() =>

    prepareRequest(

      "RECOVERY_VERIFY",

      {

        ...recovery,

        challengeId:id,

        code:"1234"
      }
    )
  );
});

test("Non Gmail identity denied",() => {

  assert.throws(() =>

    prepareRequest(

      "RECOVERY_REQUEST",

      {...recovery,email}
    )
  );
});

test("Caller supplied owner scope denied",() => {

  assert.throws(() =>

    prepareRequest(

      "RECOVERY_REQUEST",

      {...recovery,ownerId:id}
    )
  );
});

test("Registration intent uses existing route",() => {

  const request = prepareRequest(

    "REGISTRATION_INTENT",

    {email:gmail}
  );

  assert.ok(

    request.url.endsWith(
      "/registration/intents"
    )
  );
});

test("Registration send requires valid bearer",() => {

  assert.throws(() =>

    prepareRequest(

      "REGISTRATION_SEND",

      registration,

      "invalid"
    )
  );
});

test("Registration bearer preserved",() => {

  const request = prepareRequest(

    "REGISTRATION_SEND",

    registration,

    token
  );

  assert.equal(

    request.headers.Authorization,

    "Bearer "+token
  );
});

test("Unexpected bearer denied",() => {

  assert.throws(() =>

    prepareRequest(

      "RECOVERY_REQUEST",

      recovery,

      token
    )
  );
});

test("Username query injection denied",() => {

  assert.throws(() =>

    prepareRequest(

      "REGISTRATION_USERNAME",

      "user&admin=true"
    )
  );
});

test("Fixed username lookup",() => {

  const request = prepareRequest(

    "REGISTRATION_USERNAME",

    "synthetic01"
  );

  assert.equal(request.method,"GET");

  assert.equal(request.body,undefined);

  assert.ok(

    request.url.endsWith(
      "?username=synthetic01"
    )
  );
});

test("Real transport request options preserved",async()=>{

  const client = createAccountHttps({

    enabled:true,

    testOnly:true,

    fetchImpl:async(url,options)=>{

      assert.equal(

        options.redirect,"error"
      );

      assert.equal(

        options.credentials,"omit"
      );

      assert.equal(

        options.cache,"no-store"
      );

      assert.ok(options.signal);

      return json({

        status:"ACCEPTED",

        challengeId:id
      });
    }
  });

  const result = await client.execute(

    "RECOVERY_REQUEST",

    recovery
  );

  assert.equal(result.code,200);

  assert.equal(

    result.data.status,"ACCEPTED"
  );
});

test("Server rejection is not replaced with success",async()=>{

  const client = createAccountHttps({

    enabled:true,

    testOnly:true,

    fetchImpl:async()=>json({

      success:false,

      status:"RATE_LIMITED"

    },429)
  });

  const result = await client.execute(

    "RECOVERY_REQUEST",

    recovery
  );

  assert.equal(result.code,429);

  assert.equal(result.data.success,false);
});

test("Network error fails closed",async()=>{

  const client = createAccountHttps({

    enabled:true,

    testOnly:true,

    fetchImpl:async()=>{

      throw Error("Synthetic transport failure");
    }
  });

  const result = await client.execute(

    "RECOVERY_REQUEST",

    recovery
  );

  assert.equal(

    result.data.status,

    "ACCOUNT_CONNECTION_UNAVAILABLE"
  );
});

test("Oversized response denied",async()=>{

  const client = createAccountHttps({

    enabled:true,

    testOnly:true,

    fetchImpl:async()=>json({

      value:"x".repeat(17000)
    })
  });

  const result = await client.execute(

    "RECOVERY_REQUEST",

    recovery
  );

  assert.equal(result.code,503);
});

test("Non JSON response denied",async()=>{

  const client = createAccountHttps({

    enabled:true,

    testOnly:true,

    fetchImpl:async()=>new Response(

      "<html>Unavailable</html>",

      {

        headers:{

          "Content-Type":"text/html"
        }
      }
    )
  });

  const result = await client.execute(

    "RECOVERY_REQUEST",

    recovery
  );

  assert.equal(result.code,503);
});

test("Concurrent requests do not duplicate OTP",async()=>{

  let finish;

  let calls = 0;

  const client = createAccountHttps({

    enabled:true,

    testOnly:true,

    fetchImpl:async()=>{

      calls++;

      return new Promise(resolve=>{

        finish=()=>resolve(json({

          status:"ACCEPTED"
        }));
      });
    }
  });

  const first = client.execute(

    "RECOVERY_REQUEST",recovery
  );

  const second = await client.execute(

    "RECOVERY_REQUEST",recovery
  );

  assert.equal(

    second.data.status,

    "REQUEST_IN_PROGRESS"
  );

  assert.equal(calls,1);

  finish();

  await first;
});

test("Invalid request never reaches transport",async()=>{

  let calls = 0;

  const client = createAccountHttps({

    enabled:true,

    testOnly:true,

    fetchImpl:async()=>{

      calls++;

      return json({});
    }
  });

  const result = await client.execute(

    "ADMIN_REVIEW",

    {}
  );

  assert.equal(result.code,400);

  assert.equal(calls,0);
});