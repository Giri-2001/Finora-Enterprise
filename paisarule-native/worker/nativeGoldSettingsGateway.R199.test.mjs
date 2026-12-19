import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";

import {
  createNativeSettingsGateway
} from "./nativeSettingsGateway.R199.mjs";

import {
  createNativeSettingsRouter
} from "./nativeSettingsRouter.R199.mjs";

if (!globalThis.crypto) {
  globalThis.crypto = webcrypto;
}

const BASE =
  "https://native-api.paisarule.com/native/v1/owner/settings";

const ENV = Object.freeze({
  PAISARULE_NATIVE_ENABLED: "1",
  PAISARULE_NATIVE_SETTINGS_RELEASE_APPROVED: "1",
  PAISARULE_NATIVE_GOLD_SETTINGS_RELEASE_APPROVED: "1",
  PAISARULE_SETTINGS_GATEWAY_SECRET_HEX: "a".repeat(64),
});

function request(
  route,
  method = "GET",
  payload,
  headers = {}
) {
  const value = new Request(BASE + route,{
    method,
    headers:{
      Authorization:"Bearer " + "b".repeat(64),
      "CF-Connecting-IP":"192.0.2.10",
      ...(payload === undefined
        ? {}
        : {"Content-Type":"application/json"}),
      ...headers,
    },
    ...(payload === undefined
      ? {}
      : {body:JSON.stringify(payload)}),
  });

  Object.defineProperty(value,"cf",{
    value:{colo:"BOM"},
  });

  return value;
}

function harness(direct = false) {

  const calls = [];
  const delegated = [];
  let responseSize = 0;

  const factory = direct
    ? createNativeSettingsGateway
    : createNativeSettingsRouter;

  const handle = factory({

    existingFetch:async req => {
      delegated.push(req.url);
      return new Response(
        JSON.stringify({success:false}),
        {
          status:404,
          headers:{
            "Content-Type":"application/json",
          },
        }
      );
    },

    upstreamFetch:async (url,init) => {

      calls.push({url,init});

      return new Response(
        JSON.stringify({
          success:true,
          section:url.endsWith("gold-storage")
            ? "GOLD_STORAGE"
            : "GOLD_CUSTODY",
          data:"x".repeat(responseSize),
        }),
        {
          status:200,
          headers:{
            "Content-Type":"application/json",
          },
        }
      );
    },
  });

  return {
    calls,
    delegated,

    setResponseSize(size) {
      responseSize = size;
    },

    send(req,env = ENV) {
      return handle(req,env,{});
    },
  };
}

test("Gold release flag zero denies request",async () => {

  const h = harness();

  const res = await h.send(
    request("/gold-storage"),
    {
      ...ENV,
      PAISARULE_NATIVE_GOLD_SETTINGS_RELEASE_APPROVED:"0",
    }
  );

  assert.equal(res.status,404);
  assert.equal(h.calls.length,0);
});

test("Gold missing release flag denies request",async () => {

  const h = harness();
  const env = {...ENV};

  delete env.PAISARULE_NATIVE_GOLD_SETTINGS_RELEASE_APPROVED;

  const res = await h.send(
    request("/gold-storage"),env
  );

  assert.equal(res.status,404);
  assert.equal(h.calls.length,0);
});

test("Gold Storage GET uses exact signed upstream",async () => {

  const h = harness();

  const res = await h.send(
    request("/gold-storage")
  );

  assert.equal(res.status,200);

  assert.equal(
    h.calls[0].url,
    "https://api.paisarule.com/owner/settings/gold-storage"
  );

  assert.equal(h.calls[0].init.method,"GET");
  assert.equal(h.calls[0].init.redirect,"manual");

  const headers = new Headers(
    h.calls[0].init.headers
  );

  assert.match(
    headers.get("X-Paisarule-Settings-Signature"),
    /^[a-f0-9]{64}$/
  );
});

test("Gold Storage PUT preserves exact revision payload",async () => {

  const h = harness();

  const payload = {
    revision:"1",
    settings:{
      rooms:[],
      lockers:[],
      racks:[],
      updatedAt:"2026-12-17T00:00:00.000Z",
      updatedBy:"synthetic-owner",
    },
  };

  const res = await h.send(
    request("/gold-storage","PUT",payload)
  );

  assert.equal(res.status,200);
  assert.equal(h.calls[0].init.method,"PUT");

  assert.deepEqual(
    JSON.parse(
      new TextDecoder().decode(
        h.calls[0].init.body
      )
    ),
    payload
  );
});

test("Gold Custody GET uses exact upstream",async () => {

  const h = harness();

  const res = await h.send(
    request("/gold-custody")
  );

  assert.equal(res.status,200);

  assert.equal(
    h.calls[0].url,
    "https://api.paisarule.com/owner/settings/gold-custody"
  );
});

test("Gold Custody PUT denied by router",async () => {

  const h = harness();

  const res = await h.send(
    request("/gold-custody","PUT",{})
  );

  assert.equal(res.status,405);
  assert.equal(h.calls.length,0);
});

test("Gold Custody PUT denied by direct gateway",async () => {

  const h = harness(true);

  const res = await h.send(
    request("/gold-custody","PUT",{})
  );

  assert.equal(res.status,405);
  assert.equal(res.headers.get("Allow"),"GET");
  assert.equal(h.calls.length,0);
});

test("Gold Release denied by both boundaries",async () => {

  for (const direct of [false,true]) {

    const h = harness(direct);

    const res = await h.send(
      request("/gold-custody/release","PUT",{})
    );

    assert.equal(res.status,404);
    assert.equal(h.calls.length,0);
    assert.equal(h.delegated.length,0);
  }
});

test("Global native disable denies Gold",async () => {

  for (const direct of [false,true]) {

    const h = harness(direct);

    const res = await h.send(
      request("/gold-storage"),
      {...ENV,PAISARULE_NATIVE_ENABLED:"0"}
    );

    assert.equal(res.status,503);
    assert.equal(h.calls.length,0);
  }
});

test("Native Settings disable denies Gold",async () => {

  const h = harness();

  const res = await h.send(
    request("/gold-storage"),
    {
      ...ENV,
      PAISARULE_NATIVE_SETTINGS_RELEASE_APPROVED:"0",
    }
  );

  assert.equal(res.status,503);
  assert.equal(h.calls.length,0);
});

test("Gold rejects caller gateway signature",async () => {

  const h = harness();

  const res = await h.send(
    request(
      "/gold-storage",
      "GET",
      undefined,
      {
        "X-Paisarule-Settings-Signature":"c".repeat(64),
      }
    )
  );

  assert.equal(res.status,403);
  assert.equal(h.calls.length,0);
});

test("Gold oversized Save body denied",async () => {

  const h = harness();

  const res = await h.send(
    request("/gold-storage","PUT",{
      revision:"1",
      settings:{name:"x".repeat(40000)},
    })
  );

  assert.equal(res.status,413);
  assert.equal(h.calls.length,0);
});

test("Gold dedicated response budget works",async () => {

  const h = harness();

  h.setResponseSize(40000);

  const res = await h.send(
    request("/gold-storage")
  );

  assert.equal(res.status,200);
});

test("Gold oversized responses denied",async () => {

  for (const [route,limit] of [
    ["/gold-storage",1024 * 1024],
    ["/gold-custody",8 * 1024 * 1024],
  ]) {

    const h = harness();

    h.setResponseSize(limit + 1);

    const res = await h.send(
      request(route)
    );

    assert.equal(res.status,503);
  }
});

test("Gold query parameters denied",async () => {

  const h = harness();

  const res = await h.send(
    request("/gold-storage?ownerId=synthetic")
  );

  assert.equal(res.status,404);
  assert.equal(h.calls.length,0);
});