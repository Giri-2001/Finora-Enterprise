"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createNativeSettingsHttps
} = require("./nativeSettingsHttps.R199.cjs");

const BEARER = "b".repeat(64);

function settings() {

  return {
    rooms:[],
    lockers:[],
    racks:[],
    updatedAt:"2026-12-17T00:00:00.000Z",
    updatedBy:"synthetic-owner"
  };
}

function snapshot(revision = "1") {

  return {
    settings:settings(),
    revision
  };
}

function harness(options = {}) {

  const calls = [];

  let next = null;

  const transport = createNativeSettingsHttps({

    enabled:options.enabled !== false,

    fetchImpl:async (url,init) => {

      calls.push({url,init});

      if (next) {
        return next(url,init);
      }

      const custody =
        url.endsWith("/gold-custody");

      const input =
        init.body === undefined
          ? undefined
          : JSON.parse(init.body);

      const revision =
        init.method === "PUT"
          ? input.revision === null
            ? "1"
            : (BigInt(input.revision) + 1n).toString()
          : "1";

      return jsonResponse(
        custody ? "GOLD_CUSTODY" : "GOLD_STORAGE",
        custody ? [] : snapshot(revision)
      );
    }
  });

  return {
    calls,

    override(fn) {
      next = fn;
    },

    execute(
      section,
      method = "GET",
      input,
      bearer = BEARER
    ) {
      return transport.execute(
        section,method,bearer,input
      );
    }
  };
}

function jsonResponse(
  section,data,status = 200,headers = {}
) {
  return new Response(
    JSON.stringify({
      success:status === 200,
      section,
      data
    }),
    {
      status,
      headers:{
        "Content-Type":"application/json",
        ...headers
      }
    }
  );
}

test("Native Gold Storage GET exact route",async () => {

  const h = harness();

  const result = await h.execute("GOLD_STORAGE");

  assert.equal(result.httpStatus,200);
  assert.equal(result.body.success,true);
  assert.equal(result.body.data.revision,"1");

  assert.equal(
    h.calls[0].url,
    "https://native-api.paisarule.com/native/v1/owner/settings/gold-storage"
  );

  assert.equal(h.calls[0].init.method,"GET");
  assert.equal(h.calls[0].init.credentials,"omit");
  assert.equal(h.calls[0].init.redirect,"manual");
});

test("Native Gold Storage PUT preserves string revision",async () => {

  const h = harness();

  const input = {
    revision:"9007199254740993",
    settings:settings()
  };

  const result = await h.execute(
    "GOLD_STORAGE","PUT",input
  );

  assert.equal(result.httpStatus,200);

  assert.deepEqual(
    JSON.parse(h.calls[0].init.body),
    input
  );

  assert.equal(
    result.body.data.revision,
    "9007199254740994"
  );
});

test("Native Gold new configuration accepts null revision",async () => {

  const h = harness();

  const result = await h.execute(
    "GOLD_STORAGE","PUT",{
      revision:null,
      settings:settings()
    }
  );

  assert.equal(result.httpStatus,200);

  assert.equal(
    JSON.parse(h.calls[0].init.body).revision,
    null
  );
});

test("Native Gold invalid revisions never reach network",async () => {

  const h = harness();

  for (const revision of [
    1,
    "0",
    "-1",
    "01",
    "9223372036854775808",
    undefined
  ]) {

    const result = await h.execute(
      "GOLD_STORAGE","PUT",{
        revision,
        settings:settings()
      }
    );

    assert.equal(result.httpStatus,400);
  }

  assert.equal(h.calls.length,0);
});

test("Native Gold rejects renderer-supplied scope",async () => {

  const h = harness();

  for (const input of [
    {
      revision:"1",
      settings:settings(),
      ownerId:"untrusted"
    },
    {
      revision:"1",
      settings:{
        ...settings(),
        branchId:"untrusted"
      }
    }
  ]) {

    const result = await h.execute(
      "GOLD_STORAGE","PUT",input
    );

    assert.equal(result.httpStatus,400);
  }

  assert.equal(h.calls.length,0);
});

test("Native Gold Custody GET accepts array",async () => {

  const h = harness();

  const result = await h.execute("GOLD_CUSTODY");

  assert.equal(result.httpStatus,200);
  assert.deepEqual(result.body.data,[]);

  assert.equal(
    h.calls[0].url,
    "https://native-api.paisarule.com/native/v1/owner/settings/gold-custody"
  );
});

test("Native Gold Custody PUT and Release denied",async () => {

  const h = harness();

  for (const section of [
    "GOLD_CUSTODY",
    "GOLD_CUSTODY_RELEASE"
  ]) {

    const result = await h.execute(
      section,"PUT",{}
    );

    assert.equal(result.httpStatus,400);
  }

  assert.equal(h.calls.length,0);
});

test("Native Gold GET body denied",async () => {

  const h = harness();

  const result = await h.execute(
    "GOLD_STORAGE","GET",{}
  );

  assert.equal(result.httpStatus,400);
  assert.equal(h.calls.length,0);
});

test("Native Gold missing bearer denied",async () => {

  const h = harness();

  const result = await h.execute(
    "GOLD_STORAGE","GET",undefined,""
  );

  assert.equal(result.httpStatus,401);
  assert.equal(h.calls.length,0);
});

test("Native Gold disabled transport denied",async () => {

  const h = harness({enabled:false});

  const result = await h.execute("GOLD_STORAGE");

  assert.equal(result.httpStatus,503);
  assert.equal(h.calls.length,0);
});

test("Native Gold private payload field denied",async () => {

  const h = harness();

  const draft = settings();

  draft.rooms.push({
    id:"synthetic",
    token:"forbidden-test-value"
  });

  const result = await h.execute(
    "GOLD_STORAGE","PUT",{
      revision:"1",
      settings:draft
    }
  );

  assert.equal(result.httpStatus,400);
  assert.equal(h.calls.length,0);
});

test("Native Gold malformed snapshot denied",async () => {

  const h = harness();

  for (const data of [
    {settings:null,revision:"1"},
    {settings:settings(),revision:1},
    {settings:{},revision:"1"}
  ]) {

    h.override(() =>
      jsonResponse("GOLD_STORAGE",data)
    );

    const result = await h.execute("GOLD_STORAGE");

    assert.equal(result.body.success,false);
  }
});

test("Native Gold explicit empty snapshot accepted",async () => {

  const h = harness();

  h.override(() =>
    jsonResponse("GOLD_STORAGE",{
      settings:null,
      revision:null
    })
  );

  const result = await h.execute("GOLD_STORAGE");

  assert.equal(result.httpStatus,200);
  assert.equal(result.body.data.settings,null);
  assert.equal(result.body.data.revision,null);
});

test("Native Gold invalid custody response denied",async () => {

  const h = harness();

  for (const data of [{},null,[null]]) {

    h.override(() =>
      jsonResponse("GOLD_CUSTODY",data)
    );

    const result = await h.execute("GOLD_CUSTODY");

    assert.equal(result.body.success,false);
  }
});

test("Native Gold private response field denied",async () => {

  const h = harness();

  h.override(() =>
    jsonResponse("GOLD_CUSTODY",[
      {token:"forbidden-test-value"}
    ])
  );

  const result = await h.execute("GOLD_CUSTODY");

  assert.equal(result.body.success,false);
});

test("Native Gold oversized Save rejected",async () => {

  const h = harness();

  const draft = settings();

  draft.rooms.push({
    roomName:"x".repeat(40000)
  });

  const result = await h.execute(
    "GOLD_STORAGE","PUT",{
      revision:"1",
      settings:draft
    }
  );

  assert.equal(result.httpStatus,413);
  assert.equal(h.calls.length,0);
});

test("Native Gold dedicated response budget works",async () => {

  const h = harness();

  const data = snapshot();

  data.settings.rooms.push({
    roomName:"x".repeat(40000)
  });

  h.override(() =>
    jsonResponse("GOLD_STORAGE",data)
  );

  const result = await h.execute("GOLD_STORAGE");

  assert.equal(result.httpStatus,200);
});

test("Native Gold oversized responses rejected",async () => {

  const h = harness();

  for (const [section,limit,data] of [
    ["GOLD_STORAGE",1024 * 1024,snapshot()],
    ["GOLD_CUSTODY",8 * 1024 * 1024,[]]
  ]) {

    h.override(() =>
      jsonResponse(section,data,200,{
        "Content-Length":String(limit + 1)
      })
    );

    const result = await h.execute(section);

    assert.equal(result.body.success,false);
  }
});

test("Native Gold redirects never followed",async () => {

  const h = harness();

  h.override(() =>
    new Response(null,{
      status:302,
      headers:{
        Location:"https://example.invalid/"
      }
    })
  );

  const result = await h.execute("GOLD_STORAGE");

  assert.equal(result.body.success,false);
  assert.equal(h.calls.length,1);
});

test("Native Gold conflict response preserved",async () => {

  const h = harness();

  h.override(() =>
    new Response(
      JSON.stringify({
        success:false,
        errorCode:"GOLD_REVISION_CONFLICT"
      }),
      {
        status:409,
        headers:{
          "Content-Type":"application/json"
        }
      }
    )
  );

  const result = await h.execute(
    "GOLD_STORAGE","PUT",{
      revision:"1",
      settings:settings()
    }
  );

  assert.equal(result.httpStatus,409);

  assert.equal(
    result.body.errorCode,
    "GOLD_REVISION_CONFLICT"
  );
});