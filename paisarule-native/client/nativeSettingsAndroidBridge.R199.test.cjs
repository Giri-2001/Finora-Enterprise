"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const {webcrypto} = require("node:crypto");

const binding = "a".repeat(64);

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../android-cloud/renderer-reference",
    "paisarule-android-bridge.R198V57S.js"
  ),
  "utf8"
);

function fixture() {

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

  const context = {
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
  };

  vm.runInNewContext(source,context);

  function reply(result,id=messages.at(-1).id) {

    native.onmessage({
      data:JSON.stringify({
        type:"response",id,result
      })
    });
  }

  return {
    window,messages,reply,
    settings:window.paisaruleNativeSettings
  };
}

test("four fixed Settings read operations",async()=>{

  const f = fixture();

  for(const section of [
    "BUSINESS","BRANCH","OWNER","NUMBERING"
  ]) {

    const pending = f.settings.read(section,binding);

    const request = f.messages.at(-1);

    assert.equal(request.operation,"settings.read");

    assert.equal(request.input.section,section);
    assert.equal(request.input.binding,binding);

    f.reply({
      httpStatus:200,
      body:{success:true,section,data:{}}
    });

    assert.equal((await pending).httpStatus,200);
  }
});

test("invalid section never reaches native bridge",async()=>{

  const f = fixture();

  const result = await f.settings.read("UNKNOWN",binding);

  assert.equal(result.httpStatus,400);
  assert.equal(f.messages.length,0);
});

test("extra read arguments denied",async()=>{

  const f = fixture();

  const result = await f.settings.read(
    "BUSINESS",binding,"unexpected"
  );

  assert.equal(result.httpStatus,400);
  assert.equal(f.messages.length,0);
});

test("Settings save preserves payload",async()=>{

  const f = fixture();

  const pending = f.settings.save(
    "BRANCH",
    {officePhotos:[],revision:0},
    binding
  );

  assert.equal(
    f.messages[0].operation,
    "settings.save"
  );

  assert.deepEqual(
    f.messages[0].input,
    {
      section:"BRANCH",
      payload:{officePhotos:[],revision:0},
      binding
    }
  );

  f.reply({
    httpStatus:200,
    body:{success:true}
  });

  assert.equal((await pending).httpStatus,200);
});

test("large photo response reaches matching request",async()=>{

  const f = fixture();

  const photo =
    "data:image/png;base64,"+"A".repeat(1024*1024);

  const pending = f.settings.read("OWNER",binding);

  f.reply({
    httpStatus:200,
    body:{
      success:true,
      section:"OWNER",
      data:{ownerPhotos:[photo]}
    }
  });

  const result = await pending;

  assert.equal(
    result.body.data.ownerPhotos[0],
    photo
  );
});

test("large photo save reaches native bridge",async()=>{

  const f = fixture();

  const photo =
    "data:image/png;base64,"+"A".repeat(1024*1024);

  const pending = f.settings.save(
    "BRANCH",
    {officePhotos:[photo],revision:0},
    binding
  );

  assert.equal(
    f.messages[0].input.payload.officePhotos[0],
    photo
  );

  f.reply({
    httpStatus:200,
    body:{success:true}
  });

  assert.equal((await pending).httpStatus,200);
});

test("oversized photo save rejected",async()=>{

  const f = fixture();

  const result = await f.settings.save(
    "OWNER",
    {
      ownerPhotos:["A".repeat(22*1024*1024)],
      revision:0
    },
    binding
  );

  assert.equal(result.httpStatus,413);
  assert.equal(f.messages.length,0);
});

test("duplicate concurrent Settings save denied",async()=>{

  const f = fixture();

  const pending = f.settings.save(
    "BRANCH",{officePhotos:[],revision:0},binding
  );

  try {

    const result = await f.settings.save(
      "BRANCH",{officePhotos:[],revision:0},binding
    );

    assert.equal(result.httpStatus,409);
    assert.equal(f.messages.length,1);

  } finally {

    f.reply({
      httpStatus:200,
      body:{success:true}
    });
  }

  await pending;
});

test("wrong response id does not complete request",async()=>{

  const f = fixture();

  const pending = f.settings.read("BUSINESS",binding);

  f.reply({
    httpStatus:200,
    body:{success:true,data:{wrong:true}}
  },"0".repeat(32));

  f.reply({
    httpStatus:200,
    body:{success:true,data:{correct:true}}
  });

  assert.equal(
    (await pending).body.data.correct,true
  );
});

test("large response cannot bypass auth size limit",async()=>{

  const f = fixture();

  const pending =
    f.window.paisaruleNativeAuth.verifySession();

  f.reply({
    success:true,
    status:"UNEXPECTED",
    extra:"A".repeat(300000)
  });

  f.reply({
    success:true,
    status:"OWNER_SESSION_VALID"
  });

  assert.equal(
    (await pending).status,
    "OWNER_SESSION_VALID"
  );
});

test("existing native bridge surfaces preserved",()=>{

  const f = fixture();

  for(const name of [
    "paisaruleNativeAuth",
    "paisaruleNativeReception",
    "paisaruleNativeSavedAccounts",
    "paisaruleNativeAccount",
    "paisaruleNativeRecoveryLifecycle",
    "paisaruleNativeHealth",
    "paisaruleNativeSettings"
  ]) {

    assert.equal(
      typeof f.window[name],"object"
    );

    assert.equal(
      Object.isFrozen(f.window[name]),true
    );
  }
});

test("native failure normalized without retry",async()=>{

  const f = fixture();

  const pending = f.settings.read("BUSINESS",binding);

  f.reply({
    success:false,
    status:"NATIVE_CONTEXT_UNAVAILABLE"
  });

  const result = await pending;

  assert.equal(result.httpStatus,503);

  assert.equal(
    result.body.errorCode,
    "NATIVE_CONTEXT_UNAVAILABLE"
  );

  assert.equal(f.messages.length,1);
});

test("Android Gold Storage Read preserves binding",async()=>{

  const f = fixture();

  const pending =
    f.settings.read("GOLD_STORAGE",binding);

  assert.equal(f.messages.length,1);
  assert.equal(f.messages[0].operation,"settings.read");
  assert.equal(f.messages[0].input.section,"GOLD_STORAGE");
  assert.equal(f.messages[0].input.binding,binding);

  f.reply({
    httpStatus:200,
    body:{
      success:true,
      section:"GOLD_STORAGE",
      data:{
        settings:null,
        revision:null
      }
    }
  });

  assert.equal((await pending).httpStatus,200);
});

test("Android Gold Save preserves bigint revision",async()=>{

  const f = fixture();

  const payload = {
    revision:"9007199254740993",
    settings:{
      rooms:[],
      lockers:[],
      racks:[],
      updatedAt:"2026-12-17T00:00:00.000Z",
      updatedBy:"synthetic-owner"
    }
  };

  const pending =
    f.settings.save("GOLD_STORAGE",payload,binding);

  assert.equal(f.messages.length,1);
  assert.equal(f.messages[0].operation,"settings.save");

  assert.deepEqual(
    f.messages[0].input,
    {
      section:"GOLD_STORAGE",
      payload,
      binding
    }
  );

  f.reply({
    httpStatus:200,
    body:{success:true}
  });

  assert.equal((await pending).httpStatus,200);
});

test("Android Gold Custody Read returns array",async()=>{

  const f = fixture();

  const pending =
    f.settings.read("GOLD_CUSTODY",binding);

  assert.equal(f.messages.length,1);
  assert.equal(f.messages[0].input.binding,binding);

  f.reply({
    httpStatus:200,
    body:{
      success:true,
      section:"GOLD_CUSTODY",
      data:[]
    }
  });

  const result = await pending;

  assert.equal(result.httpStatus,200);
  assert.equal(result.body.data.length,0);
});

test("Android Gold Custody Save and Release denied",async()=>{

  const f = fixture();

  const results = [
    await f.settings.save("GOLD_CUSTODY",{},binding),
    await f.settings.read("GOLD_CUSTODY_RELEASE",binding),
    await f.settings.save("GOLD_CUSTODY_RELEASE",{},binding)
  ];

  for (const result of results) {
    assert.equal(result.httpStatus,400);
  }

  assert.equal(f.messages.length,0);
});

test("Android Gold larger matching response accepted",async()=>{

  const f = fixture();

  const pending =
    f.settings.read("GOLD_STORAGE",binding);

  assert.equal(f.messages.length,1);

  f.reply({
    httpStatus:200,
    body:{
      success:true,
      section:"GOLD_STORAGE",
      data:{
        revision:"1",
        settings:{
          rooms:[],
          lockers:[],
          racks:[],
          synthetic:"A".repeat(300000)
        }
      }
    }
  });

  const result = await pending;

  assert.equal(
    result.body.data.settings.synthetic.length,
    300000
  );
});

test("Android Gold invalid binding denied",async()=>{

  const f = fixture();

  const results = [
    await f.settings.read("GOLD_STORAGE","invalid"),
    await f.settings.read("GOLD_CUSTODY"),
    await f.settings.save("GOLD_STORAGE",{})
  ];

  for (const result of results) {
    assert.equal(result.httpStatus,400);
  }

  assert.equal(f.messages.length,0);
});
