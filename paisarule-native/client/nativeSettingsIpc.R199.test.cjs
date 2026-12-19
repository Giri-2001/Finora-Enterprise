"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  mountNativeCloudMain
} = require("./nativeCloudMain.R139.cjs");

const {
  createNativeOwnerHttpsClient
} = require("./nativeOwnerHttpsClient.R134.cjs");

const READ = "paisarule:cloud:settings-read";
const SAVE = "paisarule:cloud:settings-save";
const binding = "a".repeat(64);

function fixture(implementation) {

  const handlers = new Map();
  const calls = [];

  const frame = {
    url:"paisarule-app://app/index.html"
  };

  const webContents = {
    mainFrame:frame,
    isDestroyed:()=>false,
    send(){}
  };

  const event = {
    sender:webContents,
    senderFrame:frame
  };

  const fail = async () => ({
    success:false,
    status:"SESSION_REQUIRED"
  });

  let authenticated = false;
  let startResolve = null;

  const started = new Promise(resolve=>{
    startResolve=resolve;
  });

  const metadata = () => ({
    success:true,
    status:"OWNER_SESSION_VALID",
    role:"OWNER",
    ownerId:"11111111-1111-4111-8111-111111111111",
    businessId:"22222222-2222-4222-8222-222222222222",
    branchId:"33333333-3333-4333-8333-333333333333",
    binding,
    username:"testowner",
    ownerName:"Synthetic Owner",
    businessName:"Synthetic Business",
    branchName:"Synthetic Branch",
    loginAt:new Date(Date.now()-1000).toISOString(),
    databaseNow:new Date().toISOString(),
    expiresAt:new Date(Date.now()+3600000).toISOString()
  });

  const client = {

    login:fail,
    verifySession:async()=>{
      authenticated=true;
      return metadata();
    },
    touchSession:fail,
    logout:fail,
    sendRemoteLogoutOtp:fail,
    verifyRemoteLogoutOtp:fail,
    cancelRemoteLogout:fail,
    startSessionEvents:()=>{
      assert.equal(authenticated,true);

      return {
        success:true,
        status:"SESSION_EVENTS_STARTED"
      };
    },
    stopSessionEvents(){},

    async executeSettings(...args) {

      calls.push(args);

      startResolve();

      if (implementation) {
        return implementation(...args);
      }

      return {
        httpStatus:200,
        body:{
          success:true,
          section:args[0],
          data:{}
        }
      };
    }
  };

  const mounted = mountNativeCloudMain({
    client,
    webContents,
    ipcMain:{
      handle:(channel,handler)=>{
        assert.equal(handlers.has(channel),false);
        handlers.set(channel,handler);
      },
      removeHandler:channel=>{
        handlers.delete(channel);
      }
    }
  });

  return {
    mounted,
    handlers,
    event,
    calls,
    frame,
    started,

    async authenticate(){

      const result=await handlers.get(
        "paisarule:cloud:verify-session"
      )(event);

      assert.equal(
        result.success,true,
        JSON.stringify(result)
      );

      assert.equal(
        result.status,
        "OWNER_SESSION_VALID"
      );

      assert.equal(result.binding,binding);

      return result;
    },

    read:(...args)=>
      handlers.get(READ)(event,...args),
    save:(...args)=>
      handlers.get(SAVE)(event,...args)
  };
}

test("existing main registers Settings and auth channels",()=>{

  const f = fixture();

  for (const channel of [
    READ,
    SAVE,
    "paisarule:cloud:login",
    "paisarule:cloud:verify-session",
    "paisarule:cloud:touch-session",
    "paisarule:cloud:logout",
    "paisarule:cloud:saved-list"
  ]) {

    assert.equal(f.handlers.has(channel),true);
  }

  f.mounted.dispose();

  assert.equal(f.handlers.size,0);
});

test("four reads delegate to fixed authenticated operation",
async()=>{

  const f = fixture();

  await f.authenticate();

  for (const section of [
    "BUSINESS","BRANCH","OWNER","NUMBERING"
  ]) {

    const result = await f.read(section,binding);

    assert.equal(result.httpStatus,200);

    assert.deepEqual(
      f.calls.at(-1),
      [section,"GET",undefined,binding]
    );
  }

  assert.equal(f.calls.length,4);

  f.mounted.dispose();
});

test("save delegates section payload and expected binding",async()=>{

  const f = fixture();

  await f.authenticate();

  const input = {
    officePhotos:[],
    revision:0
  };

  const result = await f.save("BRANCH",input,binding);

  assert.equal(result.httpStatus,200);

  assert.deepEqual(
    f.calls[0],
    ["BRANCH","PUT",input,binding]
  );

  f.mounted.dispose();
});

test("unsupported section and extra arguments denied",
async()=>{

  const f = fixture();

  for (const args of [
    ["GOLD_CUSTODY_RELEASE",binding],
    ["https://example.invalid",binding],
    ["BUSINESS",binding,"unexpected"],
    [],
    ["__proto__",binding]
  ]) {

    const result = await f.read(...args);

    assert.equal(result.httpStatus,400);
  }

  assert.equal(f.calls.length,0);

  f.mounted.dispose();
});

test("invalid save input denied",async()=>{

  const f = fixture();

  for (const args of [
    ["BUSINESS"],
    ["BUSINESS",null,binding],
    ["BUSINESS",[],binding],
    ["BUSINESS","invalid",binding],
    ["BUSINESS",{},binding,"extra"]
  ]) {

    const result = await f.save(...args);

    assert.equal(result.httpStatus,400);
  }

  assert.equal(f.calls.length,0);

  f.mounted.dispose();
});

test("untrusted sender cannot read Settings",async()=>{

  const f = fixture();

  const result = await f.handlers.get(READ)(
    {
      sender:{},
      senderFrame:f.frame
    },
    "BUSINESS",
    binding
  );

  assert.equal(result.status,"IPC_SENDER_DENIED");
  assert.equal(f.calls.length,0);

  f.mounted.dispose();
});

test("untrusted frame cannot save Settings",async()=>{

  const f = fixture();

  const result = await f.handlers.get(SAVE)(
    {
      sender:f.event.sender,
      senderFrame:{url:f.frame.url}
    },
    "BUSINESS",
    {},
    binding
  );

  assert.equal(result.status,"IPC_SENDER_DENIED");
  assert.equal(f.calls.length,0);

  f.mounted.dispose();
});

test("external renderer origin denied",async()=>{

  const f = fixture();

  f.frame.url = "https://example.invalid/";

  const result = await f.read("BUSINESS",binding);

  assert.equal(result.status,"IPC_SENDER_DENIED");
  assert.equal(f.calls.length,0);

  f.mounted.dispose();
});

test("concurrent operation blocked",async()=>{

  let resolve;

  const gate = new Promise(r=>{resolve=r;});

  const f = fixture(()=>gate);

  await f.authenticate();

  const pending = f.read("BUSINESS",binding);

  await f.started;

  try {

    const denied = await f.save("BRANCH",{},binding);

    assert.equal(
      denied.status,
      "REQUEST_IN_PROGRESS"
    );

    assert.equal(f.calls.length,1);

  } finally {

    resolve({
      httpStatus:200,
      body:{success:true}
    });
  }

  await pending;

  f.mounted.dispose();
});

test("renderer invalidation discards late Settings response",
async()=>{

  let resolve;

  const gate = new Promise(r=>{resolve=r;});

  const f = fixture(()=>gate);

  await f.authenticate();

  const pending = f.read("BUSINESS",binding);

  await f.started;

  f.mounted.invalidateRenderer();

  resolve({
    httpStatus:200,
    body:{success:true}
  });

  const result = await pending;

  if(result.httpStatus===403){

    assert.equal(
      result.body.errorCode,
      "IPC_SENDER_DENIED"
    );

    assert.equal(result.body.success,false);
    assert.equal("data" in result.body,false);

  } else {

    assert.equal(result.success,false);

    assert.equal(
      result.status,
      "SESSION_INVALID"
    );

    assert.equal("body" in result,false);
    assert.equal("data" in result,false);
  }

  assert.equal(f.calls.length,1);

  f.mounted.dispose();
});

test("server conflict response preserved",async()=>{

  const f = fixture(async()=>({
    httpStatus:409,
    body:{
      success:false,
      errorCode:"SETTINGS_REVISION_CONFLICT"
    }
  }));

  await f.authenticate();

  const result = await f.save("BUSINESS",{},binding);

  assert.equal(result.httpStatus,409);

  assert.equal(
    result.body.errorCode,
    "SETTINGS_REVISION_CONFLICT"
  );

  f.mounted.dispose();
});

test("nonproduction owner client cannot execute Settings",
async()=>{

  const client = createNativeOwnerHttpsClient({
    enabled:true,
    testOnly:true,
    fetchImpl:async()=>{
      throw Error("NETWORK_MUST_NOT_RUN");
    }
  });

  const result = await client.executeSettings(
    "BUSINESS",
    "GET",
    undefined,
    binding
  );

  assert.equal(result.httpStatus,503);

  assert.equal(
    result.body.errorCode,
    "NATIVE_SETTINGS_DISABLED"
  );
});

test("Settings GET before verified session is denied",async()=>{

  const f=fixture();

  try {

    const result=await f.read("BUSINESS",binding);

    assert.equal(result.success,false);
    assert.equal(result.status,"SESSION_INVALID");
    assert.equal(f.calls.length,0);

  } finally {

    f.mounted.dispose();
  }
});

test("Verified session cannot read with a foreign binding",async()=>{

  const f=fixture();

  try {

    await f.authenticate();

    const result=await f.read(
      "BUSINESS","b".repeat(64)
    );

    assert.equal(result.success,false);
    assert.equal(result.status,"SESSION_INVALID");
    assert.equal(f.calls.length,0);

  } finally {

    f.mounted.dispose();
  }
});

test("Verified binding permits Gold read sections",async()=>{

  const f=fixture();

  try {

    await f.authenticate();

    for(const section of [
      "GOLD_STORAGE",
      "GOLD_CUSTODY"
    ]){

      const result=await f.read(section,binding);

      assert.equal(result.httpStatus,200);

      assert.deepEqual(
        f.calls.at(-1),
        [section,"GET",undefined,binding]
      );
    }

    assert.equal(f.calls.length,2);

  } finally {

    f.mounted.dispose();
  }
});

test("Gold Custody mutation remains forbidden",async()=>{

  const f=fixture();

  try {

    await f.authenticate();

    const result=await f.save(
      "GOLD_CUSTODY",{},binding
    );

    assert.equal(result.httpStatus,400);
    assert.equal(f.calls.length,0);

  } finally {

    f.mounted.dispose();
  }
});
