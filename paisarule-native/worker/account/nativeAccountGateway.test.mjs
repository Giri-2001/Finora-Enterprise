import test from "node:test";
import assert from "node:assert/strict";

import {

  createAccountGateway,

  isAccountPath

} from "./nativeAccountGateway.mjs";

const root =
  "https://native-api.paisarule.com/native/v1";

const env = {

  PAISARULE_NATIVE_ENABLED:"1",

  PAISARULE_NATIVE_ACCOUNT_RELEASE_APPROVED:"1",

  PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:
    "a".repeat(64),

  PAISARULE_REGISTRATION_GATEWAY_SECRET_HEX:
    "b".repeat(64)
};

const recoveryPaths = [

  "/owner/auth/recovery/request",

  "/owner/auth/recovery/verify",

  "/owner/auth/recovery/reset"
];

const registrationPaths = [

  "/registration/intents",

  "/registration/otp/send",

  "/registration/otp/verify",

  "/registration/applications/submit"
];

function request(path,{

  method = "POST",

  body = "{}",

  headers = {},

  edge = true,

  host = root

} = {}) {

  const req = new Request(host+path,{

    method,

    headers:{

      "content-type":"application/json",

      "cf-connecting-ip":"192.0.2.10",

      ...headers
    },

    ...(method === "POST"
      ? {body}
      : {})
  });

  if (edge) {

    Object.defineProperty(req,"cf",{

      value:{colo:"BOM"}
    });
  }

  return req;
}

function fixture() {

  const calls = [];

  const gateway = createAccountGateway({

    upstreamFetch:async(url,options)=>{

      calls.push({url,options});

      const target = new URL(url);

      let data = {

        success:false,

        status:"SYNTHETIC_REJECTION"
      };

      let status = 400;

      if (

        target.pathname ===
          "/registration/username-availability"

      ) {

        status = 200;

        data = {

          success:true,

          verified:true,

          username:"synthetic01",

          available:true
        };
      }

      return new Response(

        JSON.stringify(data),

        {

          status,

          headers:{

            "content-type":"application/json"
          }
        }
      );
    }
  });

  return {gateway,calls};
}

test("Exactly eight account paths recognized",()=>{

  for (const path of [

    ...recoveryPaths,

    ...registrationPaths,

    "/registration/username-availability"

  ]) {

    assert.equal(
      isAccountPath("/native/v1"+path),
      true
    );
  }

  assert.equal(

    isAccountPath(
      "/native/v1/owner/auth/login"
    ),

    false
  );
});

for (const path of recoveryPaths) {

  test("Signed existing recovery route "+path,async()=>{

    const {gateway,calls} = fixture();

    const result = await gateway.handle(

      request(path),env
    );

    assert.equal(result.status,400);

    assert.equal(calls.length,1);

    assert.equal(

      calls[0].url,

      "https://api.paisarule.com"+path
    );

    const headers = new Headers(
      calls[0].options.headers
    );

    assert.match(

      headers.get(
        "x-paisarule-owner-auth-signature"
      ),

      /^[a-f0-9]{64}$/
    );

    assert.equal(

      headers.get(
        "x-paisarule-owner-auth-ip"
      ),

      "192.0.2.10"
    );

    assert.equal(

      calls[0].options.redirect,

      "manual"
    );

    assert.equal(

      (await result.json()).status,

      "SYNTHETIC_REJECTION"
    );
  });
}

for (const path of registrationPaths) {

  test("Signed existing registration route "+path,async()=>{

    const {gateway,calls} = fixture();

    const headers = {};

    if (

      path.endsWith("/otp/send") ||

      path.endsWith("/otp/verify")

    ) {

      headers.authorization =
        "Bearer "+"c".repeat(64);
    }

    const result = await gateway.handle(

      request(path,{headers}),env
    );

    assert.equal(result.status,400);

    assert.equal(calls.length,1);

    assert.equal(

      calls[0].url,

      "https://api.paisarule.com"+path
    );

    const signed = new Headers(
      calls[0].options.headers
    );

    assert.match(

      signed.get(
        "x-paisarule-registration-signature"
      ),

      /^[a-f0-9]{64}$/
    );

    assert.equal(

      signed.get(
        "x-paisarule-registration-ip"
      ),

      "192.0.2.10"
    );

    assert.equal(

      signed.get("authorization"),

      headers.authorization || null
    );
  });
}

test("Existing username signed lookup",async()=>{

  const {gateway,calls} = fixture();

  const result = await gateway.handle(

    request(

      "/registration/username-availability?username=synthetic01",

      {method:"GET"}
    ),

    env
  );

  assert.equal(result.status,200);

  assert.equal(

    (await result.json()).available,

    true
  );

  assert.equal(calls.length,1);

  assert.equal(

    calls[0].url,

    "https://api.paisarule.com/registration/username-availability?username=synthetic01"
  );

  assert.match(

    new Headers(
      calls[0].options.headers
    ).get("x-paisarule-ingress-signature"),

    /^[a-f0-9]{64}$/
  );
});

test("Production release disabled by default",async()=>{

  const {gateway,calls} = fixture();

  const result = await gateway.handle(

    request(recoveryPaths[0]),{}
  );

  assert.equal(result.status,503);
  assert.equal(calls.length,0);
});

test("Native feature disabled",async()=>{

  const {gateway,calls} = fixture();

  const result = await gateway.handle(

    request(recoveryPaths[0]),

    {...env,PAISARULE_NATIVE_ENABLED:"0"}
  );

  assert.equal(result.status,503);
  assert.equal(calls.length,0);
});

test("Missing trusted edge denied",async()=>{

  const {gateway,calls} = fixture();

  const result = await gateway.handle(

    request(recoveryPaths[0],{

      edge:false
    }),

    env
  );

  assert.equal(result.status,403);
  assert.equal(calls.length,0);
});

test("Invalid client IP denied",async()=>{

  const {gateway,calls} = fixture();

  const result = await gateway.handle(

    request(recoveryPaths[0],{

      headers:{

        "cf-connecting-ip":"invalid"
      }
    }),

    env
  );

  assert.equal(result.status,403);
  assert.equal(calls.length,0);
});

test("Browser credentials and origins denied",async()=>{

  const {gateway,calls} = fixture();

  for (const headers of [

    {origin:"https://paisarule.com"},

    {cookie:"example=example"},

    {"sec-fetch-site":"same-origin"},

    {"cf-worker":"example.invalid"}

  ]) {

    const result = await gateway.handle(

      request(recoveryPaths[0],{headers}),

      env
    );

    assert.equal(result.status,403);
  }

  assert.equal(calls.length,0);
});

test("Wrong HTTP method denied",async()=>{

  const {gateway,calls} = fixture();

  const result = await gateway.handle(

    request(recoveryPaths[0],{

      method:"GET"
    }),

    env
  );

  assert.equal(result.status,405);
  assert.equal(calls.length,0);
});

test("Query on mutation denied",async()=>{

  const {gateway,calls} = fixture();

  const result = await gateway.handle(

    request(recoveryPaths[0]+"?x=1"),

    env
  );

  assert.equal(result.status,400);
  assert.equal(calls.length,0);
});

test("Registration OTP requires bearer",async()=>{

  const {gateway,calls} = fixture();

  const result = await gateway.handle(

    request("/registration/otp/send"),

    env
  );

  assert.equal(result.status,400);
  assert.equal(calls.length,0);
});

test("Unexpected owner bearer denied",async()=>{

  const {gateway,calls} = fixture();

  const result = await gateway.handle(

    request(recoveryPaths[0],{

      headers:{

        authorization:
          "Bearer "+"c".repeat(64)
      }
    }),

    env
  );

  assert.equal(result.status,400);
  assert.equal(calls.length,0);
});

test("Admin and arbitrary routes denied",async()=>{

  const {gateway,calls} = fixture();

  for (const path of [

    "/admin/review",

    "/owner/storage/customers/read",

    "/registration/unknown"

  ]) {

    const result = await gateway.handle(

      request(path),env
    );

    assert.equal(result.status,404);
  }

  assert.equal(calls.length,0);
});

test("Wrong host denied",async()=>{

  const {gateway,calls} = fixture();

  const result = await gateway.handle(

    request(recoveryPaths[0],{

      host:"https://example.invalid/native/v1"
    }),

    env
  );

  assert.equal(result.status,404);
  assert.equal(calls.length,0);
});

test("Missing signing secret fails closed",async()=>{

  const {gateway,calls} = fixture();

  const result = await gateway.handle(

    request(recoveryPaths[0]),

    {

      ...env,

      PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:""
    }
  );

  assert.equal(result.status,503);
  assert.equal(calls.length,0);
});

test("Client supplied signature not forwarded",async()=>{

  const {gateway,calls} = fixture();

  await gateway.handle(

    request(recoveryPaths[0],{

      headers:{

        "x-paisarule-owner-auth-signature":
          "untrusted",

        "x-forwarded-for":
          "198.51.100.10"
      }
    }),

    env
  );

  assert.equal(calls.length,1);

  const headers = new Headers(
    calls[0].options.headers
  );

  assert.match(

    headers.get(
      "x-paisarule-owner-auth-signature"
    ),

    /^[a-f0-9]{64}$/
  );

  assert.equal(

    headers.has("x-forwarded-for"),

    false
  );
});