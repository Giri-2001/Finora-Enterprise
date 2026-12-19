"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const {
  mountNativeCloudMain
} = require("./nativeCloudMain.R139.cjs");

const BINDING = "a".repeat(64);

const READ = "paisarule:cloud:settings-read";
const SAVE = "paisarule:cloud:settings-save";

function draft() {

  return {
    revision:"1",
    settings:{
      rooms:[],
      lockers:[],
      racks:[],
      updatedAt:"2026-12-17T00:00:00.000Z",
      updatedBy:"synthetic-owner",
    }
  };
}

function mainFixture(implementation) {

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

  const client = {
    login:fail,
    verifySession:fail,
    touchSession:fail,
    logout:fail,
    sendRemoteLogoutOtp:fail,
    verifyRemoteLogoutOtp:fail,
    cancelRemoteLogout:fail,
    startSessionEvents:fail,
    stopSessionEvents(){},

    async executeSettings(...args) {

      calls.push(args);

      if (implementation) {
        return implementation(...args);
      }

      return {
        httpStatus:200,
        body:{
          success:true,
          section:args[0],
          data:args[0] === "GOLD_CUSTODY"
            ? []
            : {
                settings:draft().settings,
                revision:"1"
              }
        }
      };
    }
  };

  const mounted = mountNativeCloudMain({
    client,
    webContents,
    ipcMain:{
      handle:(channel,handler)=>{
        assert.equal(
          handlers.has(channel),false
        );

        handlers.set(channel,handler);
      },

      removeHandler:channel=>{
        handlers.delete(channel);
      }
    }
  });

  return {
    mounted,
    calls,
    frame,

    read:(...args)=>
      handlers.get(READ)(event,...args),

    save:(...args)=>
      handlers.get(SAVE)(event,...args),

    untrustedRead:(...args)=>
      handlers.get(READ)(
        {
          sender:{},
          senderFrame:frame
        },
        ...args
      )
  };
}

function preloadFixture() {

  const source = fs.readFileSync(
    path.resolve(
      __dirname,
      "../windows-cloud/preload.cjs"
    ),
    "utf8"
  );

  const marker = source.indexOf(
    "// PAISARULE R199S8"
  );

  assert.ok(marker >= 0);

  const code = source.slice(marker);

  const calls = [];
  let bridge;

  vm.runInNewContext(code,{

    contextBridge:{
      exposeInMainWorld(name,value) {

        assert.equal(
          name,"paisaruleNativeSettings"
        );

        bridge = value;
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

  assert.ok(bridge);

  return {bridge,calls};
}

test("Windows Main Gold Storage Read binding",async () => {

  const h = mainFixture();

  const result = await h.read(
    "GOLD_STORAGE",BINDING
  );

  assert.equal(result.httpStatus,200);

  assert.deepEqual(h.calls[0],[
    "GOLD_STORAGE","GET",undefined,BINDING
  ]);
});

test("Windows Main Gold Storage Save binding and payload",async () => {

  const h = mainFixture();

  const input = draft();

  const result = await h.save(
    "GOLD_STORAGE",input,BINDING
  );

  assert.equal(result.httpStatus,200);

  assert.deepEqual(h.calls[0],[
    "GOLD_STORAGE","PUT",input,BINDING
  ]);
});

test("Windows Main Gold Custody Read binding",async () => {

  const h = mainFixture();

  const result = await h.read(
    "GOLD_CUSTODY",BINDING
  );

  assert.equal(result.httpStatus,200);
  assert.deepEqual(result.body.data,[]);

  assert.deepEqual(h.calls[0],[
    "GOLD_CUSTODY","GET",undefined,BINDING
  ]);
});

test("Windows Main Gold Custody Save denied",async () => {

  const h = mainFixture();

  const result = await h.save(
    "GOLD_CUSTODY",{},BINDING
  );

  assert.equal(result.httpStatus,400);
  assert.equal(h.calls.length,0);
});

test("Windows Main Gold Release denied",async () => {

  const h = mainFixture();

  for (const result of [
    await h.read(
      "GOLD_CUSTODY_RELEASE",BINDING
    ),
    await h.save(
      "GOLD_CUSTODY_RELEASE",{},BINDING
    )
  ]) {

    assert.equal(result.httpStatus,400);
  }

  assert.equal(h.calls.length,0);
});

test("Windows Main Gold invalid binding denied",async () => {

  const h = mainFixture();

  const result = await h.read(
    "GOLD_STORAGE","invalid"
  );

  assert.equal(result.body.success,false);
  assert.equal(h.calls.length,0);
});

test("Windows Main Gold untrusted sender denied",async () => {

  const h = mainFixture();

  const result = await h.untrustedRead(
    "GOLD_STORAGE",BINDING
  );

  // Existing native Main may reject an untrusted
  // sender before reaching the Settings handler.
  // In that case the outer IPC denial envelope
  // is returned instead of a Settings HTTP envelope.

  assert.ok(result && typeof result === "object");

  if (Object.prototype.hasOwnProperty.call(
    result,"body"
  )) {
    assert.equal(result.body.success,false);
    assert.ok(
      result.httpStatus === 400 ||
      result.httpStatus === 401 ||
      result.httpStatus === 403 ||
      result.httpStatus === 503
    );
  } else {
    assert.equal(result.success,false);
  }

  // The denied sender must never reach private
  // Settings authority, regardless of envelope type.
  assert.equal(h.calls.length,0);
});

test("Windows Main Gold conflict preserved",async () => {

  const h = mainFixture(async ()=>({
    httpStatus:409,
    body:{
      success:false,
      errorCode:"GOLD_REVISION_CONFLICT"
    }
  }));

  const result = await h.save(
    "GOLD_STORAGE",draft(),BINDING
  );

  assert.equal(result.httpStatus,409);

  assert.equal(
    result.body.errorCode,
    "GOLD_REVISION_CONFLICT"
  );
});

test("Windows Preload Gold Read operations",async () => {

  const h = preloadFixture();

  for (const section of [
    "GOLD_STORAGE","GOLD_CUSTODY"
  ]) {

    const result = await h.bridge.read(
      section,BINDING
    );

    assert.equal(result.httpStatus,200);
  }

  assert.deepEqual(h.calls,[
    [READ,"GOLD_STORAGE",BINDING],
    [READ,"GOLD_CUSTODY",BINDING]
  ]);
});

test("Windows Preload Gold Save forwards revision",async () => {

  const h = preloadFixture();

  const input = draft();

  const result = await h.bridge.save(
    "GOLD_STORAGE",input,BINDING
  );

  assert.equal(result.httpStatus,200);

  assert.deepEqual(h.calls[0],[
    SAVE,"GOLD_STORAGE",input,BINDING
  ]);
});

test("Windows Preload Gold Custody Save denied",async () => {

  const h = preloadFixture();

  const result = await h.bridge.save(
    "GOLD_CUSTODY",{},BINDING
  );

  assert.equal(result.httpStatus,400);
  assert.equal(h.calls.length,0);
});

test("Windows Preload Gold Release and invalid binding denied",async () => {

  const h = preloadFixture();

  const results = [
    await h.bridge.read(
      "GOLD_CUSTODY_RELEASE",BINDING
    ),
    await h.bridge.save(
      "GOLD_CUSTODY_RELEASE",{},BINDING
    ),
    await h.bridge.read(
      "GOLD_STORAGE","invalid"
    ),
    await h.bridge.save(
      "GOLD_STORAGE",draft()
    )
  ];

  for (const result of results) {

    assert.equal(result.httpStatus,400);
  }

  assert.equal(h.calls.length,0);
});