"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createRequire } = require("node:module");

const root = path.resolve(__dirname, "../..");

const localRequire = createRequire(
  path.join(root, "package.json")
);

const ts = localRequire("typescript");

const adapterPath = path.join(
  root,
  "app/renderer/v2/storage/adapters/",
  "paisaruleGoldSettingsPersistence.R199.ts"
);

const original = fs.readFileSync(
  adapterPath, "utf8"
);

const compiled = ts.transpileModule(original, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
  },
}).outputText;

const OWNER = "11111111-1111-4111-8111-111111111111";
const BUSINESS = "22222222-2222-4222-8222-222222222222";
const BRANCH = "33333333-3333-4333-8333-333333333333";

const BINDING = "a".repeat(64);
const DATE = "2026-12-17T00:00:00.000Z";

function fixture() {

  return {
    rooms: [{
      id: "test-room",
      roomNumber: 1,
      roomName: "Synthetic Test Room",
      lockerCount: 1,
      status: "ACTIVE",
      createdAt: DATE,
      updatedAt: DATE,
    }],
    lockers: [{
      id: "test-locker",
      roomId: "test-room",
      lockerNumber: 1,
      lockerName: "Synthetic Test Locker",
      rackCount: 1,
      defaultRackCapacity: 40,
      status: "ACTIVE",
      createdAt: DATE,
      updatedAt: DATE,
    }],
    racks: [{
      id: "test-rack",
      lockerId: "test-locker",
      rackNumber: 1,
      rackName: "Synthetic Test Rack",
      capacity: 40,
      status: "ACTIVE",
      createdAt: DATE,
      updatedAt: DATE,
    }],
    updatedAt: DATE,
    updatedBy: OWNER,
  };
}

function response(
  section,
  data,
  status = 200,
  headers = {}
) {

  return new Response(
    JSON.stringify({
      success: status === 200,
      section,
      data,
    }),
    {
      status,
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
    }
  );
}

function harness(options = {}) {

  let context = {
    ownerId: OWNER,
    businessId: BUSINESS,
    branchId: BRANCH,
    dataContext: "REAL",
  };

  let currentBinding = BINDING;
  let verified = true;
  let stored = fixture();
  let revision = "1";
  let allocations = [];
  let override = null;
  let verifyHook = null;

  const calls = [];

  const fakeWindow = {
    location: {
      origin:
        options.origin || "https://paisarule.com",
    },
    setTimeout,
    clearTimeout,
  };

  fakeWindow.top =
    options.framed ? {} : fakeWindow;

  const modules = {

    "../../services/business/businessContextService": {
      getBusinessContext: () => context,
    },

    "../../services/gold-loan/goldStorageSettingsService": {
      validateGoldStorageSettings: settings => ({
        valid:
          Array.isArray(settings.rooms) &&
          Array.isArray(settings.lockers) &&
          Array.isArray(settings.racks),
      }),
    },

    "./paisaruleCloudGoldReader.D521": {
      validateGoldCustody: value => {

        if (!Array.isArray(value)) {
          throw Error("INVALID_CUSTODY");
        }

        return structuredClone(value);
      },
    },

    "./paisaruleNativeSettingsTransport.R199": {

      isNativeSettingsPlatform: () =>
        options.native === true &&
        fakeWindow.top === fakeWindow &&
        [
          "https://localhost",
          "paisarule-app://app"
        ].includes(fakeWindow.location.origin),

      requestNativeSettings:
        async (section,method,payload,expectedBinding) => {

          if (
            options.native !== true ||
            options.missingBridge === true ||
            expectedBinding !== currentBinding
          ) {
            throw Error("NATIVE_SETTINGS_BRIDGE_UNAVAILABLE");
          }

          if (
            !["GOLD_STORAGE","GOLD_CUSTODY"].includes(section) ||
            (section === "GOLD_CUSTODY" && method !== "GET")
          ) {
            throw Error("INVALID_SETTINGS_OPERATION");
          }

          const route = section === "GOLD_STORAGE"
            ? "/owner/settings/gold-storage"
            : "/owner/settings/gold-custody";

          return mockFetch(route,{
            method,
            body:payload === undefined
              ? undefined
              : JSON.stringify(payload),
            credentials:"native-private-bridge",
            cache:"no-store",
            redirect:"error",
          });
        },
      readVerifiedSettingsOwnerSession:
        async expected => {

          if (verifyHook) {
            await verifyHook(expected);
          }

          if (
            !verified ||
            expected.binding !== currentBinding ||
            expected.ownerId !== context.ownerId ||
            expected.businessId !== context.businessId ||
            expected.branchId !== context.branchId
          ) {
            throw Error("SESSION_INVALID");
          }

          return {
            ...context,
            binding: currentBinding,
          };
        },
    },
  };

  async function mockFetch(route, input) {

    const body = input.body === undefined
      ? undefined
      : JSON.parse(input.body);

    calls.push({
      route,
      method: input.method,
      body,
      credentials: input.credentials,
      cache: input.cache,
      redirect: input.redirect,
    });

    if (override) {

      const result = await override(
        route, input, body
      );

      if (result !== undefined) {
        return result;
      }
    }

    if (
      route === "/owner/settings/gold-storage" &&
      input.method === "GET"
    ) {
      return response("GOLD_STORAGE", {
        settings: stored,
        revision,
      });
    }

    if (
      route === "/owner/settings/gold-custody" &&
      input.method === "GET"
    ) {
      return response(
        "GOLD_CUSTODY",
        allocations
      );
    }

    if (
      route === "/owner/settings/gold-storage" &&
      input.method === "PUT"
    ) {

      if (body.revision !== revision) {
        return response(
          "GOLD_STORAGE", null, 409
        );
      }

      revision = revision === null
        ? "1"
        : (BigInt(revision) + 1n).toString();

      stored = structuredClone(body.settings);
      stored.updatedBy = OWNER;

      return response("GOLD_STORAGE", {
        settings: stored,
        revision,
      });
    }

    throw Error("UNEXPECTED_MOCK_ROUTE");
  }

  const module = { exports: {} };

  const sandbox = {

    module,
    exports: module.exports,

    require(name) {

      if (
        !Object.prototype.hasOwnProperty.call(
          modules, name
        )
      ) {
        throw Error("UNEXPECTED_IMPORT:" + name);
      }

      return modules[name];
    },

    window: fakeWindow,
    fetch: options.native === true
      ? () => {
          throw Error("NATIVE_RENDERER_NETWORK_FORBIDDEN");
        }
      : mockFetch,

    TextEncoder,
    TextDecoder,
    AbortController,
    structuredClone,
    setTimeout,
    clearTimeout,
  };

  vm.runInNewContext(
    compiled,
    sandbox,
    { filename: adapterPath }
  );

  const create =
    module.exports.createGoldSettingsPersistence;

  return {
    create,
    calls,

    open: () => create(BINDING),

    changeContext(value) {
      context = { ...context, ...value };
    },

    changeBinding(value) {
      currentBinding = value;
    },

    denySession() {
      verified = false;
    },

    setStored(value, nextRevision) {
      stored = value;
      revision = nextRevision;
    },

    setCustody(value) {
      allocations = value;
    },

    setOverride(value) {
      override = value;
    },

    setVerifyHook(value) {
      verifyHook = value;
    },

    putCount() {
      return calls.filter(
        x => x.method === "PUT"
      ).length;
    },
  };
}

test("Gold existing configuration loads without write", async () => {

  const h = harness();
  const adapter = h.open();

  const result = await adapter.load();

  assert.equal(result.success, true);
  assert.equal(result.data.rooms.length, 1);
  assert.equal(result.data.lockers.length, 1);
  assert.equal(result.data.racks.length, 1);
  assert.equal(h.putCount(), 0);

  assert.equal(
    h.calls[0].route,
    "/owner/settings/gold-storage"
  );

  assert.equal(
    h.calls[0].credentials,
    "same-origin"
  );

  assert.equal(h.calls[0].cache, "no-store");
  assert.equal(h.calls[0].redirect, "error");

  adapter.dispose();
});

test("Gold save before successful load is blocked", async () => {

  const h = harness();
  const adapter = h.open();

  const result = await adapter.save(
    fixture(), OWNER
  );

  assert.equal(result.success, false);
  assert.equal(h.calls.length, 0);
});

test("Gold loaded revision is retained for save", async () => {

  const h = harness();
  const adapter = h.open();

  const loaded = await adapter.load();

  loaded.data.racks[0].capacity = 50;

  const saved = await adapter.save(
    loaded.data, OWNER
  );

  assert.equal(saved.success, true);

  const request = h.calls.find(
    x => x.method === "PUT"
  );

  assert.equal(request.body.revision, "1");

  assert.equal(
    request.body.settings.racks[0].capacity,
    50
  );

  assert.equal(
    saved.data.racks[0].capacity,
    50
  );

  assert.deepEqual(
    Object.keys(request.body).sort(),
    ["revision", "settings"]
  );
});

test("Gold confirmed save advances revision", async () => {

  const h = harness();
  const adapter = h.open();

  const loaded = await adapter.load();

  const first = await adapter.save(
    loaded.data, OWNER
  );

  assert.equal(first.success, true);

  const second = await adapter.save(
    first.data, OWNER
  );

  assert.equal(second.success, true);

  assert.deepEqual(
    h.calls
      .filter(x => x.method === "PUT")
      .map(x => x.body.revision),
    ["1", "2"]
  );
});

test("Gold revision conflict cannot overwrite new state", async () => {

  const h = harness();
  const adapter = h.open();

  const loaded = await adapter.load();

  h.setStored(fixture(), "2");

  const saved = await adapter.save(
    loaded.data, OWNER
  );

  assert.equal(saved.success, false);

  assert.match(
    saved.error,
    /Reload Saved/
  );

  const second = await adapter.save(
    loaded.data, OWNER
  );

  assert.equal(second.success, false);
  assert.equal(h.putCount(), 1);
});

test("Gold failed load cannot become empty writable state", async () => {

  const h = harness();
  const adapter = h.open();

  h.setOverride(() =>
    response("GOLD_STORAGE", null, 503)
  );

  const loaded = await adapter.load();

  assert.equal(loaded.success, false);

  const saved = await adapter.save(
    fixture(), OWNER
  );

  assert.equal(saved.success, false);
  assert.equal(h.putCount(), 0);
});

test("Gold explicit unconfigured state uses null revision", async () => {

  const h = harness();

  h.setStored(null, null);

  const adapter = h.open();
  const loaded = await adapter.load();

  assert.equal(loaded.success, true);
  assert.equal(loaded.data, undefined);

  const saved = await adapter.save(
    fixture(), OWNER
  );

  assert.equal(saved.success, true);

  assert.equal(
    h.calls.find(x => x.method === "PUT")
      .body.revision,
    null
  );
});

test("Gold malformed revision is rejected", async () => {

  const h = harness();

  h.setStored(fixture(), 1);

  const adapter = h.open();
  const loaded = await adapter.load();

  assert.equal(loaded.success, false);
  assert.equal(h.putCount(), 0);
});

test("Gold missing parent or invalid capacity cannot save", async () => {

  const h = harness();
  const adapter = h.open();

  const loaded = await adapter.load();

  loaded.data.racks[0].capacity = -1;

  const saved = await adapter.save(
    loaded.data, OWNER
  );

  assert.equal(saved.success, false);
  assert.equal(h.putCount(), 0);
});

test("Gold duplicate room numbering is blocked", async () => {

  const h = harness();
  const adapter = h.open();

  const loaded = await adapter.load();

  loaded.data.rooms.push({
    ...loaded.data.rooms[0],
    id: "another-room",
  });

  const saved = await adapter.save(
    loaded.data, OWNER
  );

  assert.equal(saved.success, false);
  assert.equal(h.putCount(), 0);
});

test("Gold occupied rack cannot be deleted", async () => {

  const h = harness();

  h.setCustody([{
    status: "OCCUPIED",
    location: {
      roomId: "test-room",
      lockerId: "test-locker",
      rackId: "test-rack",
      bagNumber: 20,
    },
  }]);

  const adapter = h.open();
  const loaded = await adapter.load();

  loaded.data.racks = [];
  loaded.data.lockers[0].rackCount = 0;

  const checked =
    await adapter.validateCustodyIntegrity(
      loaded.data
    );

  assert.equal(checked.success, false);

  const saved = await adapter.save(
    loaded.data, OWNER
  );

  assert.equal(saved.success, false);
  assert.equal(h.putCount(), 0);
});

test("Gold occupied bag capacity cannot be reduced", async () => {

  const h = harness();

  h.setCustody([{
    status: "OCCUPIED",
    location: {
      roomId: "test-room",
      lockerId: "test-locker",
      rackId: "test-rack",
      bagNumber: 30,
    },
  }]);

  const adapter = h.open();
  const loaded = await adapter.load();

  loaded.data.racks[0].capacity = 20;

  const saved = await adapter.save(
    loaded.data, OWNER
  );

  assert.equal(saved.success, false);
  assert.equal(h.putCount(), 0);
});

test("Gold historical custody does not block configuration", async () => {

  const h = harness();

  h.setCustody([{
    status: "RELEASED",
    location: {
      roomId: "test-room",
      lockerId: "test-locker",
      rackId: "test-rack",
      bagNumber: 40,
    },
  }]);

  const adapter = h.open();
  const loaded = await adapter.load();

  loaded.data.racks[0].capacity = 20;

  const saved = await adapter.save(
    loaded.data, OWNER
  );

  assert.equal(saved.success, true);
  assert.equal(h.putCount(), 1);
});

test("Gold custody read failure blocks save", async () => {

  const h = harness();
  const adapter = h.open();

  const loaded = await adapter.load();

  h.setOverride(route => {

    if (route.endsWith("gold-custody")) {
      return response(
        "GOLD_CUSTODY", null, 503
      );
    }
  });

  const saved = await adapter.save(
    loaded.data, OWNER
  );

  assert.equal(saved.success, false);
  assert.equal(h.putCount(), 0);
});

test("Gold changed branch blocks previous draft", async () => {

  const h = harness();
  const adapter = h.open();

  const loaded = await adapter.load();

  h.changeContext({
    branchId: "different-branch",
  });

  const saved = await adapter.save(
    loaded.data, OWNER
  );

  assert.equal(saved.success, false);
  assert.equal(h.putCount(), 0);
});

test("Gold replaced session binding blocks save", async () => {

  const h = harness();
  const adapter = h.open();

  const loaded = await adapter.load();

  h.changeBinding("b".repeat(64));

  const saved = await adapter.save(
    loaded.data, OWNER
  );

  assert.equal(saved.success, false);
  assert.equal(h.putCount(), 0);
});

test("Gold invalid session cannot load data", async () => {

  const h = harness();

  h.denySession();

  const adapter = h.open();
  const loaded = await adapter.load();

  assert.equal(loaded.success, false);
  assert.equal(h.calls.length, 0);
});

test("Gold wrong updatedBy cannot authorize save", async () => {

  const h = harness();
  const adapter = h.open();

  const loaded = await adapter.load();

  const saved = await adapter.save(
    loaded.data, "wrong-owner"
  );

  assert.equal(saved.success, false);
  assert.equal(h.putCount(), 0);
});

test("Gold wrong response section is rejected", async () => {

  const h = harness();

  h.setOverride(() =>
    response("BUSINESS", {
      settings: fixture(),
      revision: "1",
    })
  );

  const adapter = h.open();

  assert.equal(
    (await adapter.load()).success,
    false
  );
});

test("Gold incorrect save revision cannot confirm success", async () => {

  const h = harness();
  const adapter = h.open();

  const loaded = await adapter.load();

  h.setOverride((route, input) => {

    if (input.method === "PUT") {
      return response("GOLD_STORAGE", {
        settings: fixture(),
        revision: "9",
      });
    }
  });

  const saved = await adapter.save(
    loaded.data, OWNER
  );

  assert.equal(saved.success, false);

  const again = await adapter.save(
    loaded.data, OWNER
  );

  assert.equal(again.success, false);
  assert.equal(h.putCount(), 1);
});

test("Gold oversized request blocked before PUT", async () => {

  const h = harness();
  const adapter = h.open();

  const loaded = await adapter.load();

  loaded.data.rooms[0].roomName =
    "x".repeat(40000);

  const saved = await adapter.save(
    loaded.data, OWNER
  );

  assert.equal(saved.success, false);
  assert.equal(h.putCount(), 0);
});

test("Gold oversized declared response is rejected", async () => {

  const h = harness();

  h.setOverride(() =>
    response(
      "GOLD_STORAGE",
      {
        settings: fixture(),
        revision: "1",
      },
      200,
      {
        "Content-Length": "2097152",
      }
    )
  );

  const adapter = h.open();
  const loaded = await adapter.load();

  assert.equal(loaded.success, false);
});

test("Gold duplicate concurrent save denied", async () => {

  const h = harness();
  const adapter = h.open();

  const loaded = await adapter.load();

  const first = adapter.save(
    loaded.data, OWNER
  );

  const second = adapter.save(
    loaded.data, OWNER
  );

  const results = await Promise.all([
    first, second,
  ]);

  assert.equal(results[0].success, true);
  assert.equal(results[1].success, false);
  assert.equal(h.putCount(), 1);
});

test("Gold disposed adapter cannot return late read", async () => {

  const h = harness();
  const adapter = h.open();

  let complete;

  let entered;

  const started = new Promise(resolve => {
    entered = resolve;
  });

  h.setOverride(() =>
    new Promise(resolve => {
      complete = resolve;
      entered();
    })
  );

  const pending = adapter.load();

  await started;

  adapter.dispose();

  complete(response("GOLD_STORAGE", {
    settings: fixture(),
    revision: "1",
  }));

  const result = await pending;

  assert.equal(result.success, false);
  assert.equal(h.putCount(), 0);
});

test("Gold nonwebsite platform denied without network fallback", () => {

  const h = harness({
    origin: "https://localhost",
  });

  assert.throws(
    () => h.open(),
    /GOLD_WEBSITE_TRANSPORT_REQUIRED/
  );

  assert.equal(h.calls.length, 0);
});

test("Gold missing binding and framed context denied", () => {

  const h = harness();

  assert.throws(
    () => h.create(undefined),
    /GOLD_SESSION_BINDING_REQUIRED/
  );

  const framed = harness({
    framed: true,
  });

  assert.throws(
    () => framed.open(),
    /GOLD_WEBSITE_TRANSPORT_REQUIRED/
  );

  assert.equal(h.calls.length, 0);
  assert.equal(framed.calls.length, 0);
});

test("Windows Gold Read Save parity through private bridge",async()=>{

  const h = harness({
    native:true,
    origin:"paisarule-app://app"
  });

  const adapter = h.open();
  const loaded = await adapter.load();

  assert.equal(loaded.success,true);

  loaded.data.racks[0].capacity = 55;

  const saved = await adapter.save(
    loaded.data,OWNER
  );

  assert.equal(saved.success,true);
  assert.equal(saved.data.racks[0].capacity,55);
  assert.equal(h.putCount(),1);

  assert.equal(
    h.calls.find(x=>x.method==="PUT").body.revision,
    "1"
  );

  assert.ok(
    h.calls.every(
      x=>x.credentials==="native-private-bridge"
    )
  );

  adapter.dispose();
});

test("Android Gold Read Save parity through private bridge",async()=>{

  const h = harness({
    native:true,
    origin:"https://localhost"
  });

  const adapter = h.open();
  const loaded = await adapter.load();

  assert.equal(loaded.success,true);

  loaded.data.racks[0].capacity = 60;

  const saved = await adapter.save(
    loaded.data,OWNER
  );

  assert.equal(saved.success,true);
  assert.equal(saved.data.racks[0].capacity,60);
  assert.equal(h.putCount(),1);

  assert.equal(
    h.calls.find(x=>x.method==="PUT").body.revision,
    "1"
  );

  assert.ok(
    h.calls.every(
      x=>x.credentials==="native-private-bridge"
    )
  );

  adapter.dispose();
});

test("Native Gold missing bridge fails closed",async()=>{

  for (const origin of [
    "https://localhost",
    "paisarule-app://app"
  ]) {

    const h = harness({
      native:true,
      origin,
      missingBridge:true
    });

    const adapter = h.open();

    assert.equal(
      (await adapter.load()).success,
      false
    );

    assert.equal(
      (await adapter.save(fixture(),OWNER)).success,
      false
    );

    assert.equal(h.calls.length,0);
  }
});

test("Native Gold stale binding blocks Save",async()=>{

  for (const origin of [
    "https://localhost",
    "paisarule-app://app"
  ]) {

    const h = harness({
      native:true,
      origin
    });

    const adapter = h.open();
    const loaded = await adapter.load();

    assert.equal(loaded.success,true);

    h.changeBinding("b".repeat(64));

    const result = await adapter.save(
      loaded.data,OWNER
    );

    assert.equal(result.success,false);
    assert.equal(h.putCount(),0);
  }
});

test("Native Gold revision conflict cannot overwrite",async()=>{

  for (const origin of [
    "https://localhost",
    "paisarule-app://app"
  ]) {

    const h = harness({
      native:true,
      origin
    });

    const adapter = h.open();
    const loaded = await adapter.load();

    assert.equal(loaded.success,true);

    h.setStored(fixture(),"2");

    const result = await adapter.save(
      loaded.data,OWNER
    );

    assert.equal(result.success,false);

    const retry = await adapter.save(
      loaded.data,OWNER
    );

    assert.equal(retry.success,false);
    assert.equal(h.putCount(),1);
  }
});

test("Native Gold active custody prevents unsafe Save",async()=>{

  for (const origin of [
    "https://localhost",
    "paisarule-app://app"
  ]) {

    const h = harness({
      native:true,
      origin
    });

    h.setCustody([{
      status:"OCCUPIED",
      location:{
        roomId:"test-room",
        lockerId:"test-locker",
        rackId:"test-rack",
        bagNumber:30
      }
    }]);

    const adapter = h.open();
    const loaded = await adapter.load();

    assert.equal(loaded.success,true);

    loaded.data.racks[0].capacity = 20;

    const result = await adapter.save(
      loaded.data,OWNER
    );

    assert.equal(result.success,false);
    assert.equal(h.putCount(),0);
  }
});
