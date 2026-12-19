"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {webcrypto} = require("node:crypto");

const root = path.resolve(__dirname,"../..");

const binding = "a".repeat(64);
const staleBinding = "b".repeat(64);

function read(relative) {
  return fs.readFileSync(
    path.join(root,relative),"utf8"
  ).replace(/\r\n/g,"\n");
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function windowsFixture() {

  const source = read(
    "paisarule-native/windows-cloud/preload.cjs"
  );

  const marker = "// PAISARULE R199S8";

  const start = source.indexOf(marker);

  assert.ok(start >= 0);

  const calls = [];
  const surfaces = {};

  vm.runInNewContext(source.slice(start),{

    contextBridge:{
      exposeInMainWorld(name,value) {
        surfaces[name] = value;
      }
    },

    ipcRenderer:{
      invoke(...args) {
        calls.push(args);
        return Promise.resolve({
          httpStatus:200,
          body:{success:true}
        });
      }
    }
  });

  return {
    api:surfaces.paisaruleNativeSettings,
    calls
  };
}

test("Windows Read forwards expected binding",async()=>{

  const f = windowsFixture();

  await f.api.read("BUSINESS",binding);

  assert.deepEqual(plain(f.calls),[
    [
      "paisarule:cloud:settings-read",
      "BUSINESS",
      binding
    ]
  ]);
});

test("Windows Save forwards expected binding",async()=>{

  const f = windowsFixture();

  const payload = {revision:1,address:"Synthetic"};

  await f.api.save("BUSINESS",payload,binding);

  assert.deepEqual(plain(f.calls),[
    [
      "paisarule:cloud:settings-save",
      "BUSINESS",
      payload,
      binding
    ]
  ]);
});

test("Windows missing binding denied before IPC",async()=>{

  const f = windowsFixture();

  assert.equal(
    (await f.api.read("BUSINESS")).httpStatus,
    400
  );

  assert.equal(
    (await f.api.save("BUSINESS",{})).httpStatus,
    400
  );

  assert.equal(f.calls.length,0);
});

test("Windows invalid binding and extra arguments denied",async()=>{

  const f = windowsFixture();

  for(const bad of [
    null,undefined,123,"",{}, "x".repeat(64)
  ]) {

    assert.equal(
      (await f.api.read("BUSINESS",bad)).httpStatus,
      400
    );

    assert.equal(
      (await f.api.save("BUSINESS",{},bad)).httpStatus,
      400
    );
  }

  assert.equal(
    (await f.api.read(
      "BUSINESS",binding,"extra"
    )).httpStatus,
    400
  );

  assert.equal(f.calls.length,0);
});

function authorityFixture() {

  const source = read(
    "paisarule-native/client/nativeOwnerHttpsClient.R134.cjs"
  );

  const start = source.indexOf(
    "async function executeSettings("
  );

  const end = source.indexOf(
    "async function logout()",start
  );

  assert.ok(start >= 0 && end > start);

  const session = {

    ownerId:"synthetic-owner",

    businessId:"synthetic-business",

    branchId:"synthetic-branch",

    binding
  };

  const state = {

    token:"synthetic-private-token",

    identity:{...session},

    snapshot:{...session},

    verifyCalls:0,

    transportCalls:0,

    switchDuringVerify:false,

    switchDuringTransport:false
  };

  const context = {

    enabled:true,

    production:true,

    pending:false,

    accountLease:null,

    identity:state.identity,

    token:state.token,

    vault:{
      snapshot:()=>state.snapshot
    },

    sameScope(a,b) {
      return !!a && !!b &&
        a.ownerId===b.ownerId &&
        a.businessId===b.businessId &&
        a.branchId===b.branchId;
    },

    async verifySession() {

      state.verifyCalls++;

      if(state.switchDuringVerify) {

        state.snapshot = {
          ...session,
          binding:staleBinding
        };

        context.token = "replacement-token";
      }

      return {
        ...session,
        success:true,
        status:"OWNER_SESSION_VALID"
      };
    },

    settingsTransport:{

      async execute(section,method,token,input) {

        state.transportCalls++;

        assert.equal(
          token,"synthetic-private-token"
        );

        if(state.switchDuringTransport) {

          state.snapshot = {
            ...session,
            binding:staleBinding
          };

          context.token = "replacement-token";
        }

        return {
          httpStatus:200,
          body:{
            success:true,
            section,
            data:{
              businessId:session.businessId,
              branchId:session.branchId
            }
          }
        };
      }
    }
  };

  vm.runInNewContext(
    source.slice(start,end) +
    "\nthis.executeSettings=executeSettings;",
    context
  );

  return {
    state,
    context,
    execute:context.executeSettings
  };
}

test("Private Windows authority accepts matching binding",async()=>{

  const f = authorityFixture();

  const result = await f.execute(
    "BUSINESS","GET",undefined,binding
  );

  assert.equal(result.httpStatus,200);
  assert.equal(f.state.verifyCalls,1);
  assert.equal(f.state.transportCalls,1);
});

test("Private Windows authority rejects stale Read",async()=>{

  const f = authorityFixture();

  const result = await f.execute(
    "BUSINESS","GET",undefined,staleBinding
  );

  assert.equal(result.httpStatus,401);
  assert.equal(
    result.body.errorCode,
    "SETTINGS_SESSION_CHANGED"
  );

  assert.equal(f.state.verifyCalls,0);
  assert.equal(f.state.transportCalls,0);
});

test("Private Windows authority rejects stale Save",async()=>{

  const f = authorityFixture();

  const result = await f.execute(
    "BUSINESS","PUT",
    {revision:1},
    staleBinding
  );

  assert.equal(result.httpStatus,401);
  assert.equal(f.state.verifyCalls,0);
  assert.equal(f.state.transportCalls,0);
});

test("Private Windows authority rejects malformed binding",async()=>{

  const f = authorityFixture();

  for(const value of [
    undefined,null,123,"bad"
  ]) {

    const result = await f.execute(
      "BUSINESS","GET",undefined,value
    );

    assert.equal(result.httpStatus,400);
    assert.equal(
      result.body.errorCode,
      "INVALID_SESSION_BINDING"
    );
  }

  assert.equal(f.state.verifyCalls,0);
  assert.equal(f.state.transportCalls,0);
});

test("Account switch during verification blocks Save dispatch",async()=>{

  const f = authorityFixture();

  f.state.switchDuringVerify = true;

  const result = await f.execute(
    "BUSINESS","PUT",{revision:1},binding
  );

  assert.equal(result.body.success,false);

  assert.equal(f.state.verifyCalls,1);
  assert.equal(f.state.transportCalls,0);
});

test("Account switch during transport discards stale success",async()=>{

  const f = authorityFixture();

  f.state.switchDuringTransport = true;

  const result = await f.execute(
    "BUSINESS","GET",undefined,binding
  );

  assert.equal(result.httpStatus,401);

  assert.equal(
    result.body.errorCode,
    "SESSION_REVALIDATION_REQUIRED"
  );

  assert.equal(f.state.transportCalls,1);
});

function androidFixture() {

  const source = read(
    "paisarule-native/android-cloud/renderer-reference/" +
    "paisarule-android-bridge.R198V57S.js"
  );

  const messages = [];

  const native = {
    postMessage(raw) {
      messages.push(JSON.parse(raw));
    }
  };

  const window = {

    PaisaruleAndroidNative:native,

    isSecureContext:true,

    addEventListener(){}
  };

  window.top = window;

  vm.runInNewContext(source,{

    window,

    location:{origin:"https://localhost"},

    document:{
      visibilityState:"visible",
      addEventListener(){}
    },

    crypto:webcrypto,

    TextEncoder,

    setTimeout,

    clearTimeout
  });

  function reply(result) {

    assert.ok(messages.length > 0);

    native.onmessage({

      data:JSON.stringify({

        type:"response",

        id:messages.at(-1).id,

        result
      })
    });
  }

  return {

    api:window.paisaruleNativeSettings,

    window,

    messages,

    reply
  };
}

test("Android four Reads preserve expected binding",async()=>{

  const f = androidFixture();

  for(const section of [
    "BUSINESS","BRANCH","OWNER","NUMBERING"
  ]) {

    const pending = f.api.read(section,binding);

    try {

      const message = f.messages.at(-1);

      assert.equal(
        message.operation,"settings.read"
      );

      assert.deepEqual(message.input,{
        section,
        binding
      });

    } finally {

      f.reply({
        httpStatus:200,
        body:{success:true}
      });

      await pending;
    }
  }

  assert.equal(f.messages.length,4);
});

test("Android Save snapshots payload and binding",async()=>{

  const f = androidFixture();

  const payload = {
    officePhotos:[],
    revision:1
  };

  const pending = f.api.save(
    "BRANCH",payload,binding
  );

  try {

    payload.revision = 99;

    assert.deepEqual(
      f.messages.at(-1).input,
      {
        section:"BRANCH",
        payload:{
          officePhotos:[],
          revision:1
        },
        binding
      }
    );

  } finally {

    f.reply({
      httpStatus:200,
      body:{success:true}
    });

    await pending;
  }
});

test("Android missing binding denied before message",async()=>{

  const f = androidFixture();

  const read = await f.api.read("BUSINESS");

  const save = await f.api.save("BUSINESS",{});

  assert.equal(read.httpStatus,400);
  assert.equal(save.httpStatus,400);

  assert.equal(f.messages.length,0);
});

test("Android invalid binding denied before message",async()=>{

  const f = androidFixture();

  for(const value of [
    null,123,{}, "bad"
  ]) {

    const result = await f.api.read(
      "BUSINESS",value
    );

    assert.equal(result.httpStatus,400);
  }

  assert.equal(f.messages.length,0);
});

test("Android native session rejection preserved",async()=>{

  const f = androidFixture();

  const pending = f.api.save(
    "BUSINESS",{revision:1},staleBinding
  );

  f.reply({
    httpStatus:401,
    body:{
      success:false,
      errorCode:"SETTINGS_SESSION_CHANGED"
    }
  });

  const result = await pending;

  assert.equal(result.httpStatus,401);

  assert.equal(
    result.body.errorCode,
    "SETTINGS_SESSION_CHANGED"
  );

  assert.equal(f.messages.length,1);
});

test("Android large photo Save retains binding",async()=>{

  const f = androidFixture();

  const payload = {
    ownerPhotos:[
      "data:image/png;base64," +
      "A".repeat(1024*1024)
    ],
    revision:1
  };

  const pending = f.api.save(
    "OWNER",payload,binding
  );

  try {

    assert.equal(
      f.messages.at(-1).input.binding,
      binding
    );

    assert.deepEqual(
      f.messages.at(-1).input.payload,
      payload
    );

  } finally {

    f.reply({
      httpStatus:200,
      body:{success:true}
    });

    await pending;
  }
});

function rendererFixture(platform) {

  const ts = require(
    path.join(root,"node_modules","typescript")
  );

  const source = read(
    "app/renderer/v2/storage/adapters/" +
    "paisaruleNativeSettingsTransport.R199.ts"
  );

  const code = ts.transpileModule(source,{

    compilerOptions:{
      target:ts.ScriptTarget.ES2022,
      module:ts.ModuleKind.CommonJS
    }
  }).outputText;

  const calls = [];

  const window = {

    location:{
      origin:platform==="windows"
        ? "paisarule-app://app"
        : "https://localhost",

      protocol:platform==="windows"
        ? "paisarule-app:"
        : "https:",

      hostname:platform==="windows"
        ? "app"
        : "localhost"
    },

    paisaruleNativeSettings:{

      async read(...args) {

        calls.push(args);

        return {
          httpStatus:200,
          body:{success:true}
        };
      },

      async save(...args) {

        calls.push(args);

        return {
          httpStatus:200,
          body:{success:true}
        };
      }
    }
  };

  window.top = window;

  const module = {exports:{}};

  vm.runInNewContext(code,{

    window,

    module,

    exports:module.exports,

    Response,

    require(name) {

      assert.equal(
        name,
        "./paisaruleCloudCustomerTransport.D521"
      );

      return {
        readVerifiedCloudOwnerSession:async()=>{
          throw Error("Unexpected Website request");
        }
      };
    }
  });

  return {
    api:module.exports,
    calls
  };
}

for(const platform of ["windows","android"]) {

  test(platform+" renderer forwards verified Read binding",async()=>{

    const f = rendererFixture(platform);

    const result = await f.api.requestNativeSettings(
      "BUSINESS","GET",undefined,binding
    );

    assert.equal(result.status,200);

    assert.deepEqual(plain(f.calls),[
      ["BUSINESS",binding]
    ]);
  });

  test(platform+" renderer forwards verified Save binding",async()=>{

    const f = rendererFixture(platform);

    const payload = {revision:1};

    const result = await f.api.requestNativeSettings(
      "BUSINESS","PUT",payload,binding
    );

    assert.equal(result.status,200);

    assert.deepEqual(plain(f.calls),[
      ["BUSINESS",payload,binding]
    ]);
  });

  test(platform+" renderer denies missing binding",async()=>{

    const f = rendererFixture(platform);

    await assert.rejects(
      f.api.requestNativeSettings(
        "BUSINESS","GET",undefined,undefined
      ),
      /INVALID_SESSION_BINDING/
    );

    assert.equal(f.calls.length,0);
  });
}