import test from "node:test";
import assert from "node:assert/strict";

import worker from "./worker.production.R158.mjs";
import original from "./worker.production.mjs";

const HOST="https://native-api.paisarule.com";

const approved=Object.freeze({

  PAISARULE_NATIVE_ENABLED:"1",

  PAISARULE_NATIVE_RECOVERY_RELEASE_APPROVED:"1"
});

const recoveryPaths=[

  "/native/v1/owner/auth/recovery/request",

  "/native/v1/owner/auth/recovery/verify",

  "/native/v1/owner/auth/recovery/reset"
];

const registrationPaths=[

  "/native/v1/registration/username-availability",

  "/native/v1/registration/intents",

  "/native/v1/registration/otp/send",

  "/native/v1/registration/otp/verify",

  "/native/v1/registration/applications/submit",

  "/native/v1/registration/automatic/submit"
];

function makeRequest(path,options={}){

  return new Request(

    HOST+path,

    {

      method:"POST",

      ...options
    }
  );
}

for(const path of recoveryPaths){

  test("Default recovery release denied: "+path,async()=>{

    const response=await worker.fetch(
      makeRequest(path),{}
    );

    assert.equal(response.status,503);

    assert.equal(

      (await response.json()).status,

      "RECOVERY_RELEASE_PENDING"
    );
  });

  test("Old account flag cannot enable recovery: "+path,async()=>{

    const response=await worker.fetch(

      makeRequest(path),

      {

        PAISARULE_NATIVE_ENABLED:"1",

        PAISARULE_NATIVE_ACCOUNT_RELEASE_APPROVED:"1"
      }
    );

    assert.equal(response.status,503);

    assert.equal(

      (await response.json()).status,

      "RECOVERY_RELEASE_PENDING"
    );
  });

  test("Approved recovery still requires trusted edge: "+path,async()=>{

    // No Cloudflare edge metadata is supplied.
    // Original ingress protection must deny this
    // request before any upstream network access.

    const response=await worker.fetch(

      makeRequest(path),

      approved
    );

    assert.equal(response.status,403);

    assert.equal(

      (await response.json()).status,

      "UNVERIFIED_INGRESS"
    );
  });
}

for(const path of registrationPaths){

  test("Registration stays locked: "+path,async()=>{

    const response=await worker.fetch(

      makeRequest(path),

      {

        ...approved,

        PAISARULE_NATIVE_ACCOUNT_RELEASE_APPROVED:"1"
      }
    );

    assert.equal(response.status,503);

    assert.equal(

      (await response.json()).status,

      "REGISTRATION_RELEASE_PENDING"
    );
  });
}

test("Native feature disabled blocks recovery",async()=>{

  const response=await worker.fetch(

    makeRequest(recoveryPaths[0]),

    {

      PAISARULE_NATIVE_ENABLED:"0",

      PAISARULE_NATIVE_RECOVERY_RELEASE_APPROVED:"1"
    }
  );

  assert.equal(response.status,503);
});

test("Incorrect hostname is denied",async()=>{

  const request=new Request(

    "https://example.com"+recoveryPaths[0],

    {method:"POST"}
  );

  const response=await worker.fetch(
    request,approved
  );

  assert.equal(response.status,404);
});

test("Browser-origin recovery remains denied",async()=>{

  const response=await worker.fetch(

    makeRequest(

      recoveryPaths[0],

      {

        headers:{
          Origin:"https://paisarule.com"
        }
      }
    ),

    approved
  );

  assert.equal(response.status,403);

  assert.equal(

    (await response.json()).status,

    "INGRESS_DENIED"
  );
});

test("Original environment cannot be mutated",async()=>{

  await worker.fetch(

    makeRequest(recoveryPaths[0]),

    approved
  );

  assert.equal(

    Object.hasOwn(

      approved,

      "PAISARULE_NATIVE_ACCOUNT_RELEASE_APPROVED"
    ),

    false
  );
});

test("Original disabled health response remains identical",async()=>{

  const request=()=>makeRequest(

    "/native/v1/health",

    {method:"GET"}
  );

  const before=await original.fetch(request(),{});

  const after=await worker.fetch(request(),{});

  assert.equal(after.status,before.status);

  assert.equal(

    await after.text(),

    await before.text()
  );
});

test("Unknown route preserves original response",async()=>{

  const request=()=>makeRequest(
    "/native/v1/unknown-r186"
  );

  const before=await original.fetch(request(),{});

  const after=await worker.fetch(request(),{});

  assert.equal(after.status,before.status);

  assert.equal(

    await after.text(),

    await before.text()
  );
});

test("Disabled owner login response remains identical",async()=>{

  const request=()=>makeRequest(
    "/native/v1/owner/auth/login"
  );

  const before=await original.fetch(request(),{});

  const after=await worker.fetch(request(),{});

  assert.equal(after.status,before.status);

  assert.equal(

    await after.text(),

    await before.text()
  );
});