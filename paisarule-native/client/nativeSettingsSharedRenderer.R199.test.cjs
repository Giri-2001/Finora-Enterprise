"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const root = path.resolve(__dirname,"../..");

const ts = require(
  path.join(root,"node_modules","typescript")
);

const folder = path.join(
  root,
  "app/renderer/v2/storage/adapters"
);

const scope = Object.freeze({
  ownerId:"11111111-1111-4111-8111-111111111111",
  businessId:"22222222-2222-4222-8222-222222222222",
  branchId:"33333333-3333-4333-8333-333333333333",
  binding:"a".repeat(64)
});

const fields = {
  address:"Synthetic address",
  phone:"",
  email:"",
  gst:"",
  revision:0
};

function verifiedSession() {

  return {
    ...scope,
    success:true,
    httpStatus:200,
    role:"OWNER",
    status:"OWNER_SESSION_VALID",
    databaseNow:"2026-01-01T00:00:00.000Z",
    expiresAt:"2026-01-01T01:00:00.000Z"
  };
}

function dataFor(section,input) {

  if(section === "NUMBERING") {

    return input
      ? {
          status:"LOCKED",
          configuration:{
            ownerId:scope.ownerId,
            businessId:scope.businessId,
            branchId:scope.branchId,
            startingCustomerNumber:
              input.startingCustomerNumber,
            nextCustomerNumber:
              input.startingCustomerNumber,
            lastIssuedCustomerNumber:null
          }
        }
      : {
          status:"UNCONFIGURED",
          configuration:null
        };
  }

  return {
    businessId:scope.businessId,
    branchId:scope.branchId,

    ...(section === "BUSINESS"
      ? {
          ...fields,
          currency:"INR",
          timeZone:"Asia/Kolkata"
        }
      : section === "BRANCH"
        ? {officePhotos:[]}
        : {ownerPhotos:[]}),

    ...(input || {}),

    revision:input
      ? input.revision+1
      : 0
  };
}

function envelope(section,input) {

  return {
    success:true,
    section,
    data:dataFor(section,input)
  };
}

function loadSource(name,globals={},imports={}) {

  const filename=path.join(folder,name+".ts");

  const code=ts.transpileModule(
    fs.readFileSync(filename,"utf8"),
    {
      compilerOptions:{
        target:ts.ScriptTarget.ES2022,
        module:ts.ModuleKind.CommonJS
      }
    }
  ).outputText;

  const module={exports:{}};

  vm.runInNewContext(code,{

    module,
    exports:module.exports,

    require(name) {

      if(
        !Object.prototype.hasOwnProperty.call(
          imports,name
        )
      ) {
        throw Error("UNEXPECTED_IMPORT "+name);
      }

      return imports[name];
    },

    Response,
    AbortSignal,

    fetch:async()=>{
      throw Error("DIRECT_NETWORK_DENIED");
    },

    ...globals

  },{filename});

  return module.exports;
}

function fixture(platform) {

  const calls=[];

  const origin=platform === "website"
    ? "https://paisarule.com"
    : platform === "windows"
      ? "paisarule-app://app"
      : "https://localhost";

  const window={
    location:{
      origin,
      protocol:platform === "windows"
        ? "paisarule-app:"
        : "https:",
      hostname:platform === "windows"
        ? "app"
        : platform === "website"
          ? "paisarule.com"
          : "localhost"
    }
  };

  window.top=window;

  window.paisaruleNativeReception={

    async validate() {
      return verifiedSession();
    }
  };

  window.paisaruleNativeSettings={

    async read(section) {

      calls.push(["GET",section]);

      return {
        httpStatus:200,
        body:envelope(section)
      };
    },

    async save(section,payload) {

      calls.push(["PUT",section]);

      return {
        httpStatus:200,
        body:envelope(section,payload)
      };
    }
  };

  const adapter=loadSource(
    "paisaruleNativeSettingsTransport.R199",
    {window},
    {
      "./paisaruleCloudCustomerTransport.D521":{
        readVerifiedCloudOwnerSession:async expected=>{

          assert.equal(platform,"website");
          assert.equal(expected.binding,scope.binding);

          return verifiedSession();
        }
      }
    }
  );

  const shared=loadSource(
    "paisaruleCloudSettingsTransport.D521",
    {window}
  );

  const fetchImpl=async(url,init)=>{

    assert.equal(platform,"website");
    assert.equal(init.credentials,"same-origin");
    assert.equal(init.redirect,"error");
    assert.equal(init.cache,"no-store");

    const section={
      business:"BUSINESS",
      branch:"BRANCH",
      profile:"OWNER",
      numbering:"NUMBERING"
    }[url.split("/").at(-1)];

    calls.push([init.method,section]);

    return new Response(
      JSON.stringify(
        envelope(
          section,
          init.body
            ? JSON.parse(init.body)
            : undefined
        )
      ),
      {
        status:200,
        headers:{
          "Content-Type":"application/json"
        }
      }
    );
  };

  function transport(extra={}) {

    return shared.createCloudSettingsTransport({

      readVerifiedScope:async()=>{

        await adapter.readVerifiedSettingsOwnerSession(
          scope
        );

        return scope;
      },

      getOrigin:()=>origin,
      fetchImpl,

      ...(platform === "website"
        ? {}
        : {
            nativeRequest:
              adapter.requestNativeSettings
          }),

      ...extra
    });
  }

  return {
    window,adapter,calls,transport
  };
}

const sections=[
  "BUSINESS","BRANCH","OWNER","NUMBERING"
];

for(const platform of [
  "website","windows","android"
]) {

  test(platform+" four-section read parity",async()=>{

    const f=fixture(platform);

    const client=f.transport();

    assert.equal(
      f.adapter.isCloudSettingsPlatform(),
      true
    );

    for(const section of sections) {

      const result=await client.read(section);

      assert.ok(result);
    }

    assert.equal(f.calls.length,4);
  });
}

for(const platform of [
  "website","windows","android"
]) {

  test(platform+" four-section save parity",async()=>{

    const f=fixture(platform);

    const client=f.transport();

    await client.save("BUSINESS",fields);

    await client.save("BRANCH",{
      officePhotos:[],
      revision:0
    });

    await client.save("OWNER",{
      ownerPhotos:[],
      revision:0
    });

    await client.save("NUMBERING",{
      startingCustomerNumber:100001
    });

    assert.equal(f.calls.length,4);
  });
}

test("native scope mismatch denies request",async()=>{

  const f=fixture("windows");

  f.window.paisaruleNativeReception.validate=
    async()=>({
      ...verifiedSession(),
      binding:"b".repeat(64)
    });

  await assert.rejects(
    f.transport().read("BUSINESS"),
    /CLOUD_SESSION_SCOPE_CHANGED/
  );

  assert.equal(f.calls.length,0);
});

test("missing native bridge has no network fallback",async()=>{

  const f=fixture("android");

  delete f.window.paisaruleNativeSettings;

  await assert.rejects(
    f.transport().read("BUSINESS"),
    /NATIVE_SETTINGS_BRIDGE_UNAVAILABLE/
  );

  assert.equal(f.calls.length,0);
});

test("invalid numbering blocked on all platforms",async()=>{

  for(const platform of [
    "website","windows","android"
  ]) {

    const f=fixture(platform);

    await assert.rejects(
      f.transport().save("NUMBERING",{
        startingCustomerNumber:991001
      }),
      /INVALID_STARTING_CUSTOMER_NUMBER/
    );

    assert.equal(f.calls.length,0);
  }
});

test("incorrect revision cannot confirm save",async()=>{

  const f=fixture("windows");

  f.window.paisaruleNativeSettings.save=
    async(section,payload)=>({

      httpStatus:200,

      body:{
        success:true,
        section,
        data:{
          ...dataFor(section,payload),
          revision:payload.revision
        }
      }
    });

  await assert.rejects(
    f.transport().save("BUSINESS",fields),
    /SETTINGS_SAVE_CONFIRMATION_MISMATCH/
  );
});

test("incorrect business scope rejected",async()=>{

  const f=fixture("android");

  f.window.paisaruleNativeSettings.read=
    async section=>({

      httpStatus:200,

      body:{
        success:true,
        section,
        data:{
          ...dataFor(section),
          businessId:scope.ownerId
        }
      }
    });

  await assert.rejects(
    f.transport().read("BUSINESS"),
    /SETTINGS_BUSINESS_MISMATCH/
  );
});

test("stale disposed request cannot return data",async()=>{

  const f=fixture("windows");

  let release;
  let started;

  const ready=new Promise(r=>{started=r});

  const gate=new Promise(r=>{release=r});

  f.window.paisaruleNativeSettings.read=
    async section=>{

      started();
      await gate;

      return {
        httpStatus:200,
        body:envelope(section)
      };
    };

  const client=f.transport();

  const pending=client.read("BUSINESS");

  const assertion=assert.rejects(
    pending,/STALE_SETTINGS_REQUEST/
  );

  await ready;

  client.invalidate();

  release();

  await assertion;
});