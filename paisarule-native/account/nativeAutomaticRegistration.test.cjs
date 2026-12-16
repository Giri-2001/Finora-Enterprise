"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {
  randomUUID,
  randomBytes
}=require("node:crypto");

const {

  prepareAutomaticRequest,

  projectAutomaticResult,

  createAutomaticRegistration

}=require("./nativeAutomaticRegistration.cjs");

const input=Object.freeze({

  registrationIntentId:randomUUID(),

  email:"synthetic@gmail.com",

  challengeId:randomUUID(),

  bearerToken:randomBytes(32).toString("hex"),

  profile:{

    businessName:"Synthetic Business",

    branchArea:"Synthetic Area",

    ownerName:"Synthetic Owner",

    whatsapp:"9876543210",

    username:"synthetic01"
  },

  password:"Synthetic123!",

  confirmPassword:"Synthetic123!"
});

function result(overrides={}) {

  return {

    code:201,

    data:{

      success:true,

      status:"SELF_REGISTERED",

      accessStatus:"LOCKED",

      registrationIntentId:
        input.registrationIntentId,

      ...overrides
    }
  };
}

function json(value,status=201) {

  return new Response(

    JSON.stringify(value),

    {

      status,

      headers:{

        "Content-Type":"application/json"
      }
    }
  );
}

test("Fixed automatic registration route",()=>{

  const request=
    prepareAutomaticRequest(input);

  assert.equal(

    request.url,

    "https://native-api.paisarule.com/native/v1/registration/automatic/submit"
  );

  assert.equal(request.method,"POST");
});

test("Original registration payload preserved",()=>{

  const request=
    prepareAutomaticRequest(input);

  assert.deepEqual(

    JSON.parse(request.body),

    input
  );

  assert.equal(

    request.headers.Authorization,

    "Bearer "+input.bearerToken
  );
});

test("Password confirmation mismatch rejected",()=>{

  assert.throws(()=>

    prepareAutomaticRequest({

      ...input,

      confirmPassword:"Different123!"
    })
  );
});

test("Extra owner authority fields rejected",()=>{

  assert.throws(()=>

    prepareAutomaticRequest({

      ...input,

      ownerId:randomUUID()
    })
  );
});

test("Invalid registration bearer rejected",()=>{

  assert.throws(()=>

    prepareAutomaticRequest({

      ...input,

      bearerToken:"invalid"
    })
  );
});

test("Unapproved production activation blocked",()=>{

  assert.throws(()=>

    createAutomaticRegistration({

      enabled:true,

      production:true
    }),

    /AUTOMATIC_REGISTRATION_RELEASE_PENDING/
  );
});

test("Production test transport prohibited",()=>{

  assert.throws(()=>

    createAutomaticRegistration({

      production:true,

      fetchImpl:async()=>{}
    })
  );
});

test("Disabled transport sends no request",async()=>{

  const client=createAutomaticRegistration();

  const response=await client.submit(input);

  assert.equal(

    response.data.status,

    "AUTOMATIC_REGISTRATION_DISABLED"
  );
});

test("Confirmed SELF_REGISTERED preserved",()=>{

  const response=projectAutomaticResult(

    result(),

    input.registrationIntentId
  );

  assert.equal(response.code,201);

  assert.equal(
    response.data.status,
    "SELF_REGISTERED"
  );
});

test("Legacy pending registration is not success",()=>{

  const response=projectAutomaticResult(

    result({status:"PENDING"}),

    input.registrationIntentId
  );

  assert.equal(response.data.success,false);
});

test("Unexpected unlocked subscription denied",()=>{

  const response=projectAutomaticResult(

    result({accessStatus:"ACTIVE"}),

    input.registrationIntentId
  );

  assert.equal(response.data.success,false);
});

test("Wrong registration identity denied",()=>{

  const response=projectAutomaticResult(

    result({
      registrationIntentId:randomUUID()
    }),

    input.registrationIntentId
  );

  assert.equal(response.data.success,false);
});

test("Private fields never projected",()=>{

  const response=projectAutomaticResult(

    result({

      bearerToken:input.bearerToken,

      password:input.password
    }),

    input.registrationIntentId
  );

  const serialized=JSON.stringify(response);

  assert.equal(

    serialized.includes(input.bearerToken),

    false
  );

  assert.equal(

    serialized.includes(input.password),

    false
  );
});

test("Synthetic transport preserves HTTPS options",async()=>{

  const client=createAutomaticRegistration({

    enabled:true,

    testOnly:true,

    fetchImpl:async(url,options)=>{

      assert.equal(options.redirect,"error");

      assert.equal(options.credentials,"omit");

      assert.equal(options.cache,"no-store");

      assert.ok(options.signal);

      return json(result().data);
    }
  });

  const response=await client.submit(input);

  assert.equal(response.code,201);
});

test("Network failure cannot create fake success",async()=>{

  const client=createAutomaticRegistration({

    enabled:true,

    testOnly:true,

    fetchImpl:async()=>{

      throw Error("Synthetic network error");
    }
  });

  const response=await client.submit(input);

  assert.equal(response.data.success,false);
});

test("Concurrent submissions are blocked",async()=>{

  let finish;

  let calls=0;

  const client=createAutomaticRegistration({

    enabled:true,

    testOnly:true,

    fetchImpl:async()=>{

      calls++;

      return new Promise(resolve=>{

        finish=()=>resolve(
          json(result().data)
        );
      });
    }
  });

  const first=client.submit(input);

  const second=await client.submit(input);

  assert.equal(second.code,409);

  assert.equal(calls,1);

  finish();

  await first;
});

test("Oversized response rejected",async()=>{

  const client=createAutomaticRegistration({

    enabled:true,

    testOnly:true,

    fetchImpl:async()=>json({

      value:"x".repeat(17000)
    })
  });

  const response=await client.submit(input);

  assert.equal(response.data.success,false);
});

test("Server rejection never becomes success",async()=>{

  const client=createAutomaticRegistration({

    enabled:true,

    testOnly:true,

    fetchImpl:async()=>json({

      success:false,

      status:"RATE_LIMITED"

    },429)
  });

  const response=await client.submit(input);

  assert.equal(response.data.success,false);
});