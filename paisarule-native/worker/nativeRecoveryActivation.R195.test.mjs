import test from "node:test";
import assert from "node:assert/strict";

import worker from "./worker.production.R195.mjs";
import existing from "./worker.production.R158.mjs";

const host="https://native-api.paisarule.com";

const env={

  PAISARULE_NATIVE_ENABLED:"1",

  PAISARULE_NATIVE_RECOVERY_RELEASE_APPROVED:"1",

  PAISARULE_NATIVE_ACCOUNT_RELEASE_APPROVED:"0"
};

const reset="/native/v1/owner/auth/recovery/reset";

for(const method of ["GET","POST","PUT","DELETE"]){

  test("Password reset locked: "+method,async()=>{

    const response=await worker.fetch(

      new Request(host+reset,{method}),

      env
    );

    assert.equal(response.status,503);

    assert.equal(

      (await response.json()).status,

      "PASSWORD_RESET_RELEASE_PENDING"
    );
  });
}

for(const path of [

  "/native/v1/owner/auth/recovery/request",

  "/native/v1/owner/auth/recovery/verify"

]){

  test("OTP ingress security preserved: "+path,async()=>{

    const response=await worker.fetch(

      new Request(host+path,{method:"POST"}),

      env
    );

    assert.equal(response.status,403);

    assert.equal(

      (await response.json()).status,

      "UNVERIFIED_INGRESS"
    );
  });
}

for(const path of [

  "/native/v1/registration/username-availability",

  "/native/v1/registration/intents",

  "/native/v1/registration/otp/send",

  "/native/v1/registration/otp/verify",

  "/native/v1/registration/applications/submit",

  "/native/v1/registration/automatic/submit"

]){

  test("Registration locked: "+path,async()=>{

    const response=await worker.fetch(

      new Request(host+path,{method:"POST"}),

      env
    );

    assert.equal(response.status,503);

    assert.equal(

      (await response.json()).status,

      "REGISTRATION_RELEASE_PENDING"
    );
  });
}

test("Unknown route retains existing contract",async()=>{

  const make=()=>new Request(

    host+"/native/v1/unknown-r195"
  );

  const before=await existing.fetch(make(),{});

  const after=await worker.fetch(make(),{});

  assert.equal(before.status,after.status);

  assert.equal(

    await before.text(),

    await after.text()
  );
});