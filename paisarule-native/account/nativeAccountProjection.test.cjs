"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  randomUUID,
  randomBytes
} = require("node:crypto");

const {
  createNativeAccountVault
} = require("./nativeAccountVault.cjs");

const {
  createNativeAccountProjection
} = require("./nativeAccountProjection.cjs");

const email="synthetic@gmail.com";

const token=randomBytes(32).toString("hex");

const id=randomUUID();

const challenge=randomUUID();

const grant=randomUUID();

function fixture() {

  const projection =
    createNativeAccountProjection();

  const created =
    projection.projectRegistrationIntent({

      code:201,

      data:{

        success:true,

        status:"CREATED",

        registrationIntentId:id,

        bearerToken:token,

        email,

        expiresInSeconds:900
      }

    },{email},1,20);

  return {projection,created};
}

function recoveryFixture() {

  const projection =
    createNativeAccountProjection();

  const input={

    username:"synthetic01",

    email,

    challengeId:challenge
  };

  const verified =
    projection.projectRecoveryGrant({

      code:200,

      data:{

        status:"VERIFIED",

        challengeId:challenge,

        authorizationId:grant,

        authorizationToken:token
      }

    },input,1,120000);

  const reset={

    ...input,

    authorizationId:grant,

    authorizationToken:
      verified.data.authorizationToken,

    newPassword:"Synthetic123!",

    confirmPassword:"Synthetic123!"
  };

  return {projection,verified,reset};
}

test("Registration keeps original lifetime",()=>{

  const f=fixture();

  assert.equal(f.created.code,201);

  assert.equal(
    f.created.data.expiresInSeconds,
    900
  );
});

test("Registration bearer never exposed",()=>{

  const f=fixture();

  assert.notEqual(
    f.created.data.bearerToken,
    token
  );

  assert.equal(
    JSON.stringify(f.created).includes(token),
    false
  );
});

test("Native send resolves private bearer",()=>{

  const f=fixture();

  const request=f.projection.registrationRequest(

    "REGISTRATION_SEND",

    {registrationIntentId:id,email},

    f.created.data.bearerToken,

    1
  );

  assert.equal(request.bearer,token);
});

test("Wrong identity cannot access registration",()=>{

  const f=fixture();

  assert.throws(()=>

    f.projection.registrationRequest(

      "REGISTRATION_SEND",

      {
        registrationIntentId:id,
        email:"other@gmail.com"
      },

      f.created.data.bearerToken,

      1
    )
  );
});

test("Wrong generation cannot access registration",()=>{

  const f=fixture();

  assert.throws(()=>

    f.projection.registrationRequest(

      "REGISTRATION_SEND",

      {registrationIntentId:id,email},

      f.created.data.bearerToken,

      2
    )
  );
});

test("Raw bearer cannot act as local handle",()=>{

  const f=fixture();

  assert.throws(()=>

    f.projection.registrationRequest(

      "REGISTRATION_SEND",

      {registrationIntentId:id,email},

      token,

      1
    )
  );
});

test("OTP verification requires sent challenge",()=>{

  const f=fixture();

  assert.throws(()=>

    f.projection.registrationRequest(

      "REGISTRATION_VERIFY",

      {
        registrationIntentId:id,
        email,
        challengeId:challenge,
        otpCode:"123456"
      },

      f.created.data.bearerToken,

      1
    )
  );
});

test("Registration send and verify phase",()=>{

  const f=fixture();

  const handle=f.created.data.bearerToken;

  f.projection.registrationRequest(

    "REGISTRATION_SEND",

    {registrationIntentId:id,email},

    handle,

    1
  );

  const sent=f.projection.projectRegistrationSend({

    code:200,

    data:{

      success:true,

      status:"OTP_SENT",

      challengeId:challenge,

      unexpectedPrivateValue:token
    }
  });

  assert.equal(sent.data.status,"OTP_SENT");

  assert.equal(
    JSON.stringify(sent).includes(token),
    false
  );

  const request=f.projection.registrationRequest(

    "REGISTRATION_VERIFY",

    {
      registrationIntentId:id,
      email,
      challengeId:challenge,
      otpCode:"123456"
    },

    handle,

    1
  );

  assert.equal(request.bearer,token);

  const verified=f.projection.projectRegistrationVerify({

    code:200,

    data:{

      success:true,

      status:"OTP_VERIFIED"
    }
  });

  assert.equal(
    verified.data.status,
    "OTP_VERIFIED"
  );
});

test("Legacy submission not substituted for automatic",()=>{

  const f=fixture();

  assert.throws(()=>

    f.projection.registrationRequest(

      "REGISTRATION_SUBMIT",

      {registrationIntentId:id,email},

      f.created.data.bearerToken,

      1
    )
  );
});

test("Recovery grant never exposes private token",()=>{

  const f=recoveryFixture();

  assert.equal(f.verified.data.status,"VERIFIED");

  assert.notEqual(
    f.verified.data.authorizationToken,
    token
  );

  assert.equal(
    JSON.stringify(f.verified).includes(token),
    false
  );
});

test("Reset resolves private authorization once",()=>{

  const f=recoveryFixture();

  const request =
    f.projection.recoveryResetRequest(f.reset,1);

  assert.equal(
    request.authorizationToken,
    token
  );

  assert.throws(()=>

    f.projection.recoveryResetRequest(f.reset,1)
  );
});

test("Wrong challenge cannot reset password",()=>{

  const f=recoveryFixture();

  assert.throws(()=>

    f.projection.recoveryResetRequest({

      ...f.reset,

      challengeId:randomUUID()

    },1)
  );
});

test("Password mismatch denied",()=>{

  const f=recoveryFixture();

  assert.throws(()=>

    f.projection.recoveryResetRequest({

      ...f.reset,

      confirmPassword:"Different123!"

    },1)
  );
});

test("Clearing projection removes flow authority",()=>{

  const f=recoveryFixture();

  f.projection.clear();

  assert.throws(()=>

    f.projection.recoveryResetRequest(f.reset,1)
  );
});

test("Registration lifetime cannot exceed 900 seconds",()=>{

  const vault=createNativeAccountVault();

  assert.throws(()=>vault.store({

    group:"REGISTRATION",

    identity:email,

    generation:1,

    flowId:id,

    token,

    lifetimeMs:900001
  }));
});

test("Registration expiry enforced by vault",()=>{

  let clock=1000;

  const vault=createNativeAccountVault({

    now:()=>clock
  });

  vault.store({

    group:"REGISTRATION",

    identity:email,

    generation:1,

    flowId:id,

    token,

    lifetimeMs:900000
  });

  assert.equal(vault.active(),true);

  clock+=900000;

  assert.equal(vault.active(),false);
});

test("Recovery expiry limit remains unchanged",()=>{

  const vault=createNativeAccountVault();

  assert.throws(()=>vault.store({

    group:"RECOVERY",

    identity:"synthetic01|"+email,

    generation:1,

    flowId:grant,

    token,

    lifetimeMs:300001
  }));
});

test("Mismatched recovery challenge response rejected",()=>{

  const p=createNativeAccountProjection();

  const result=p.projectRecoveryGrant({

    code:200,

    data:{

      status:"VERIFIED",

      challengeId:randomUUID(),

      authorizationId:grant,

      authorizationToken:token
    }

  },{

    username:"synthetic01",

    email,

    challengeId:challenge

  },1,120000);

  assert.equal(result.code,503);
});