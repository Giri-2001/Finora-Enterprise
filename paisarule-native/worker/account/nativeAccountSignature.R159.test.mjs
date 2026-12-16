import test from "node:test";
import assert from "node:assert/strict";

import {
  createHmac,
  createHash,
  randomBytes
} from "node:crypto";

import {
  createRequire
} from "node:module";

import {
  createAccountGateway
} from "./nativeAccountGateway.mjs";

const require = createRequire(import.meta.url);

const {
  createRegistrationSignedGatewayCore
} = require(
  "../../../paisarule-api/registrationSignedGatewayCore.js"
);

const ownerSecret =
  randomBytes(32).toString("hex");

const registrationSecret =
  randomBytes(32).toString("hex");

const env = Object.freeze({

  PAISARULE_NATIVE_ENABLED:"1",

  PAISARULE_NATIVE_ACCOUNT_RELEASE_APPROVED:"1",

  PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:
    ownerSecret,

  PAISARULE_REGISTRATION_GATEWAY_SECRET_HEX:
    registrationSecret
});

const root =
  "https://native-api.paisarule.com/native/v1";

const ip = "192.0.2.10";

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

const token = randomBytes(32).toString("hex");

function sha(value) {

  return createHash("sha256")
    .update(value)
    .digest("hex");
}

function sign(secret,input) {

  return createHmac(

    "sha256",

    Buffer.from(secret,"hex")

  ).update(

    JSON.stringify(input),

    "utf8"

  ).digest("hex");
}

function createRequest(path,{

  method = "POST",

  body = "{}",

  authorization

} = {}) {

  const headers = {

    "content-type":"application/json",

    "cf-connecting-ip":ip
  };

  if (authorization !== undefined) {

    headers.authorization = authorization;
  }

  const request = new Request(root+path,{

    method,

    headers,

    ...(method === "POST" ? {body} : {})
  });

  Object.defineProperty(request,"cf",{

    value:{colo:"BOM"}
  });

  return request;
}

function fixture() {

  const calls = [];

  const consumed = new Set();

  const verifier =
    createRegistrationSignedGatewayCore({

      secret:Buffer.from(
        registrationSecret,"hex"
      ),

      nonceStore:{

        async consumeOnce(key) {

          if (consumed.has(key)) {

            return false;
          }

          consumed.add(key);

          return true;
        }
      }
    });

  const gateway = createAccountGateway({

    upstreamFetch:async(url,options)=>{

      calls.push({

        url,

        method:options.method,

        headers:new Headers(options.headers),

        body:Buffer.from(
          options.body ?? ""
        )
      });

      if (

        new URL(url).pathname ===
          "/registration/username-availability"

      ) {

        return new Response(

          JSON.stringify({

            success:true,

            verified:true,

            username:"synthetic01",

            available:true
          }),

          {

            status:200,

            headers:{

              "content-type":"application/json"
            }
          }
        );
      }

      return new Response(

        JSON.stringify({

          success:false,

          status:"SYNTHETIC_ONLY"
        }),

        {

          status:400,

          headers:{

            "content-type":"application/json"
          }
        }
      );
    }
  });

  return {gateway,calls,verifier};
}

function registrationInput(call) {

  return {

    method:call.method,

    path:new URL(call.url).pathname,

    ip:call.headers.get(
      "x-paisarule-registration-ip"
    ),

    timestamp:call.headers.get(
      "x-paisarule-registration-time"
    ),

    nonce:call.headers.get(
      "x-paisarule-registration-nonce"
    ),

    body:call.body,

    authorization:
      call.headers.get("authorization") || ""
  };
}

function registrationSignature(call) {

  return call.headers.get(
    "x-paisarule-registration-signature"
  );
}

for (const path of registrationPaths) {

  test(

    "Actual backend registration verifier: "+path,

    async()=>{

      const f = fixture();

      const requiresBearer =

        path.endsWith("/otp/send") ||

        path.endsWith("/otp/verify");

      const response = await f.gateway.handle(

        createRequest(path,{

          ...(requiresBearer

            ? {authorization:"Bearer "+token}

            : {})
        }),

        env
      );

      assert.equal(response.status,400);

      assert.equal(f.calls.length,1);

      const call = f.calls[0];

      const input =
        registrationInput(call);

      assert.equal(

        await f.verifier.verify(

          input,

          registrationSignature(call)
        ),

        true
      );

      assert.equal(

        input.authorization,

        requiresBearer

          ? "Bearer "+token

          : ""
      );
    }
  );
}

test("Actual backend rejects replay",async()=>{

  const f = fixture();

  await f.gateway.handle(

    createRequest(registrationPaths[0]),

    env
  );

  const call = f.calls[0];

  const input = registrationInput(call);

  const signature =
    registrationSignature(call);

  assert.equal(

    await f.verifier.verify(
      input,signature
    ),

    true
  );

  assert.equal(

    await f.verifier.verify(
      input,signature
    ),

    false
  );
});

for (const field of [

  "body",

  "ip",

  "path",

  "authorization",

  "nonce",

  "timestamp"

]) {

  test(

    "Actual backend rejects tampered "+field,

    async()=>{

      const f = fixture();

      await f.gateway.handle(

        createRequest(registrationPaths[0]),

        env
      );

      const call = f.calls[0];

      const input =
        registrationInput(call);

      const modified = {...input};

      const changes = {

        body:Buffer.from(
          '{"changed":true}'
        ),

        ip:"198.51.100.10",

        path:registrationPaths[3],

        authorization:"Bearer "+token,

        nonce:randomBytes(16).toString("hex"),

        timestamp:String(
          Number(input.timestamp)-1
        )
      };

      modified[field] = changes[field];

      assert.equal(

        await f.verifier.verify(

          modified,

          registrationSignature(call)
        ),

        false
      );

      // Invalid signatures must not consume
      // the valid original request nonce.

      assert.equal(

        await f.verifier.verify(

          input,

          registrationSignature(call)
        ),

        true
      );
    }
  );
}

test("Actual backend rejects stale signed request",async()=>{

  const f = fixture();

  await f.gateway.handle(

    createRequest(registrationPaths[0]),

    env
  );

  const call = f.calls[0];

  const input = registrationInput(call);

  input.timestamp = String(

    Math.floor(Date.now()/1000)-120
  );

  const signature = f.verifier.sign(input);

  assert.equal(

    await f.verifier.verify(
      input,signature
    ),

    false
  );
});

for (const path of recoveryPaths) {

  test(

    "Owner recovery canonical HMAC: "+path,

    async()=>{

      const f = fixture();

      const result = await f.gateway.handle(

        createRequest(path,{

          body:'{"username":"synthetic01"}'
        }),

        env
      );

      assert.equal(result.status,400);

      assert.equal(f.calls.length,1);

      const call = f.calls[0];

      const headers = call.headers;

      const canonical = [

        "PAISARULE_OWNER_AUTH_GATEWAY_V1",

        "POST",

        path,

        "api.paisarule.com",

        "https://paisarule.com",

        "application/json",

        ip,

        headers.get(
          "x-paisarule-owner-auth-time"
        ),

        headers.get(
          "x-paisarule-owner-auth-nonce"
        ),

        sha(call.body),

        sha("")
      ];

      assert.equal(

        headers.get(
          "x-paisarule-owner-auth-signature"
        ),

        sign(ownerSecret,canonical)
      );

      assert.equal(

        headers.get("origin"),

        "https://paisarule.com"
      );

      assert.equal(

        headers.get("authorization"),

        null
      );

      assert.equal(

        headers.get("cookie"),

        null
      );
    }
  );
}

test("Username canonical ingress HMAC",async()=>{

  const f = fixture();

  const target =

    "/registration/username-availability" +

    "?username=synthetic01";

  const result = await f.gateway.handle(

    createRequest(target,{

      method:"GET"
    }),

    env
  );

  assert.equal(result.status,200);

  assert.equal(f.calls.length,1);

  const call = f.calls[0];

  const canonical = [

    "PAISARULE_USERNAME_INGRESS_V2",

    "GET",

    target,

    ip,

    call.headers.get(
      "x-paisarule-ingress-time"
    ),

    call.headers.get(
      "x-paisarule-ingress-nonce"
    )
  ];

  assert.equal(

    call.headers.get(
      "x-paisarule-ingress-signature"
    ),

    sign(registrationSecret,canonical)
  );
});

test("Separate signing authorities are enforced",async()=>{

  const f = fixture();

  await f.gateway.handle(

    createRequest(registrationPaths[0]),

    env
  );

  const call = f.calls[0];

  const wrongVerifier =
    createRegistrationSignedGatewayCore({

      secret:Buffer.from(ownerSecret,"hex"),

      nonceStore:{

        async consumeOnce() {

          return true;
        }
      }
    });

  assert.equal(

    await wrongVerifier.verify(

      registrationInput(call),

      registrationSignature(call)
    ),

    false
  );
});

test("Production activation flag remains required",async()=>{

  const f = fixture();

  const result = await f.gateway.handle(

    createRequest(registrationPaths[0]),

    {

      ...env,

      PAISARULE_NATIVE_ACCOUNT_RELEASE_APPROVED:"0"
    }
  );

  assert.equal(result.status,503);

  assert.equal(f.calls.length,0);
});