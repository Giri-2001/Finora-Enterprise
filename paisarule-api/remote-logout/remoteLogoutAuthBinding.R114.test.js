"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");

const {randomUUID}=require("node:crypto");
const {Readable}=require("node:stream");

const {
  createOwnerAuthDispatch,
  createOwnerAuthProductionRuntime
}=require("../ownerAuthProductionRuntime.R114.js");

function fixture(options={}){

  let loginCalls=0;
  let capturedContext=null;

  const conflict={

    success:false,

    status:"ALREADY_LOGGED_IN",

    recoveryAvailable:true,

    intentId:randomUUID(),

    recoveryToken:"a".repeat(64),

    maskedEmail:"durxxx171@gmail.com",

    recoveryExpiresAt:new Date(
      Date.now()+600000
    ).toISOString(),

    email:"private.owner171@gmail.com",

    passwordHash:"private-hash",

    oldSessionToken:"private-old-token",

    device:{

      deviceName:"Test Windows Laptop",

      platform:"WINDOWS_EXE",

      operatingSystem:"Windows",

      loginAt:new Date().toISOString(),

      rawIp:"192.0.2.114",

      location:{
        city:"Test City",
        region:"Test Region",
        countryCode:"IN",
        approximate:true,
        coordinates:"private"
      }
    }
  };

  const dispatch=createOwnerAuthDispatch({

    enabled:true,

    gateway:{

      async authenticate(req){

        return options.unauthorized
          ? null
          : req;
      },

      verifiedIp(){

        return "192.0.2.114";
      }
    },

    rateLimits:{

      async allowLoginIp(){

        return options.rateDenied!==true;
      },

      async allowLoginUsername(){

        return true;
      }
    },

    async setupRoute(){},

    async login(credentials,context){

      loginCalls++;

      capturedContext=context;

      assert.equal(
        credentials.username,
        "testowner"
      );

      return {

        ...conflict,

        ...options.result
      };
    }
  });

  async function request(extra={}){

    const req=Readable.from([

      Buffer.from(JSON.stringify({

        username:"testowner",

        password:"synthetic-password-114",

        ...extra
      }))
    ]);

    req.method="POST";
    req.url="/owner/auth/login";

    const headers={};

    const res={

      statusCode:200,

      headersSent:false,

      writableEnded:false,

      setHeader(key,value){

        headers[key.toLowerCase()]=value;
      },

      end(value){

        this.body=JSON.parse(value);
        this.writableEnded=true;
      }
    };

    await dispatch.handle(req,res);

    return {

      status:res.statusCode,

      body:res.body,

      headers
    };
  }

  return {

    request,

    loginCalls:()=>loginCalls,

    context:()=>capturedContext
  };
}

test("Conflict forwards verified masked Gmail",async()=>{

  const f=fixture();

  const r=await f.request();

  assert.equal(r.status,409);

  assert.equal(
    r.body.maskedEmail,
    "durxxx171@gmail.com"
  );

  assert.equal(
    r.body.recoveryAvailable,
    true
  );

  assert.equal(
    r.headers["cache-control"],
    "no-store"
  );
});

test("Full registered Gmail and password remain private",async()=>{

  const f=fixture();
  const r=await f.request();

  const text=JSON.stringify(r.body);

  assert.equal(
    text.includes("private.owner171@gmail.com"),
    false
  );

  assert.equal(
    Object.hasOwn(r.body,"passwordHash"),
    false
  );

  assert.equal(
    Object.hasOwn(r.body,"oldSessionToken"),
    false
  );
});

test("Previous device details are allowlisted",async()=>{

  const f=fixture();
  const r=await f.request();

  assert.equal(
    r.body.device.deviceName,
    "Test Windows Laptop"
  );

  assert.equal(
    r.body.device.platform,
    "WINDOWS_EXE"
  );

  assert.equal(
    Object.hasOwn(r.body.device,"rawIp"),
    false
  );

  assert.equal(
    Object.hasOwn(
      r.body.device.location,
      "coordinates"
    ),
    false
  );
});

test("Trusted login IP comes from gateway",async()=>{

  const f=fixture();

  await f.request();

  assert.deepEqual(
    f.context(),
    {
      trustedIngress:true,
      trustedIp:"192.0.2.114"
    }
  );
});

test("Caller supplied email rejected",async()=>{

  const f=fixture();

  const r=await f.request({

    email:"other@gmail.com"
  });

  assert.equal(r.status,400);
  assert.equal(f.loginCalls(),0);
});

test("Caller supplied ingress context rejected",async()=>{

  const f=fixture();

  const r=await f.request({

    trustedIngress:true,

    trustedIp:"192.0.2.200"
  });

  assert.equal(r.status,400);
  assert.equal(f.loginCalls(),0);
});

test("Unauthorized gateway cannot invoke login",async()=>{

  const f=fixture({

    unauthorized:true
  });

  const r=await f.request();

  assert.equal(r.status,403);
  assert.equal(f.loginCalls(),0);
});

test("Existing login IP rate limit preserved",async()=>{

  const f=fixture({

    rateDenied:true
  });

  const r=await f.request();

  assert.equal(r.status,429);
  assert.equal(f.loginCalls(),0);
});

test("Legacy conflict remains unchanged",async()=>{

  const f=fixture({

    result:{
      recoveryAvailable:false
    }
  });

  const r=await f.request();

  assert.deepEqual(r.body,{

    success:false,

    status:"ALREADY_LOGGED_IN"
  });
});

test("Malformed recovery token cannot be exposed",async()=>{

  const f=fixture({

    result:{
      recoveryToken:"invalid"
    }
  });

  const r=await f.request();

  assert.equal(
    Object.hasOwn(r.body,"recoveryToken"),
    false
  );
});

test("Unmasked email cannot be exposed",async()=>{

  const f=fixture({

    result:{
      maskedEmail:"private.owner171@gmail.com"
    }
  });

  const r=await f.request();

  assert.equal(
    Object.hasOwn(r.body,"maskedEmail"),
    false
  );

  assert.equal(
    Object.hasOwn(r.body,"recoveryToken"),
    false
  );
});

test("Disabled production authentication remains disabled",()=>{

  const runtime=
    createOwnerAuthProductionRuntime();

  assert.equal(
    runtime.enabled,
    false
  );
});

test("R114 runtime factory remains disabled by default",()=>{

  const {
    createRemoteLogoutRuntime
  }=require("./remoteLogoutRuntime.R114.js");

  const runtime=createRemoteLogoutRuntime();

  assert.equal(
    runtime.enabled,
    false
  );
});