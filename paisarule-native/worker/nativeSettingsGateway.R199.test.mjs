import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, createHash } from "node:crypto";

import {
  createNativeSettingsGateway
} from "./nativeSettingsGateway.R199.mjs";

const base = "https://native-api.paisarule.com";
const path = "/native/v1/owner/settings/business";
const authorization = "Bearer " + "a".repeat(64);

const env = {
  PAISARULE_NATIVE_SETTINGS_RELEASE_APPROVED: "1",
  PAISARULE_SETTINGS_GATEWAY_SECRET_HEX: "b".repeat(64)
};

function request({
  url = base + path,
  method = "GET",
  headers = {},
  body,
  trusted = true
} = {}) {

  const value = new Request(url,{
    method,
    headers,
    ...(body === undefined ? {} : {body})
  });

  if(trusted) {

    if (!value.headers.has("CF-Connecting-IP")) {
      value.headers.set(
        "CF-Connecting-IP","192.0.2.10"
      );
    }
    Object.defineProperty(value,"cf",{
      value:{colo:"BOM"}
    });
  }

  return value;
}

function fixture() {

  const calls = [];

  const handle = createNativeSettingsGateway({

    existingFetch: async () =>
      new Response(null,{status:404}),

    upstreamFetch: async (url,init) => {

      calls.push({url,init});

      return new Response(
        JSON.stringify({
          success:true,
          section:"BUSINESS",
          data:{}
        }),
        {
          status:200,
          headers:{
            "Content-Type":"application/json"
          }
        }
      );
    }

  });

  return {handle,calls};
}

test("disabled release makes no upstream request",async()=>{

  const {handle,calls} = fixture();

  const result = await handle(
    request({headers:{authorization}}),
    {}
  );

  assert.equal(result.status,503);
  assert.equal(calls.length,0);
});

test("missing authentication denied",async()=>{

  const {handle,calls} = fixture();

  const result = await handle(request(),env);

  assert.equal(result.status,401);
  assert.equal(calls.length,0);
});

test("browser cookie rejected",async()=>{

  const {handle,calls} = fixture();

  const result = await handle(
    request({
      headers:{
        authorization,
        cookie:"dummy=1"
      }
    }),
    env
  );

  assert.equal(result.status,403);
  assert.equal(calls.length,0);
});

test("unverified edge metadata denied",async()=>{

  const {handle,calls} = fixture();

  const result = await handle(
    request({
      trusted:false,
      headers:{authorization}
    }),
    env
  );

  assert.equal(result.status,403);
  assert.equal(calls.length,0);
});

test("unsupported HTTP method denied",async()=>{

  const {handle,calls} = fixture();

  const result = await handle(
    request({
      method:"POST",
      headers:{authorization}
    }),
    env
  );

  assert.equal(result.status,405);
  assert.equal(calls.length,0);
});

test("query parameter denied",async()=>{

  const {handle,calls} = fixture();

  const result = await handle(
    request({
      url:base+path+"?ownerId=invalid",
      headers:{authorization}
    }),
    env
  );

  assert.equal(result.status,400);
  assert.equal(calls.length,0);
});

test("non-allowlisted gold route stays unavailable",async()=>{

  const {handle,calls} = fixture();

  const result = await handle(
    request({
      url:base+"/native/v1/owner/settings/gold-storage",
      headers:{authorization}
    }),
    env
  );

  assert.equal(result.status,404);
  assert.equal(calls.length,0);
});

test("client cannot supply gateway signature",async()=>{

  const {handle,calls} = fixture();

  const result = await handle(
    request({
      headers:{
        authorization,
        "X-Paisarule-Settings-Signature":"fake"
      }
    }),
    env
  );

  assert.equal(result.status,403);
  assert.equal(calls.length,0);
});

test("all four GET routes use existing upstream",async()=>{

  const {handle,calls} = fixture();

  for(const section of [
    "business","branch","profile","numbering"
  ]) {

    const result = await handle(
      request({
        url:base+"/native/v1/owner/settings/"+section,
        headers:{authorization}
      }),
      env
    );

    assert.equal(result.status,200);

    const call = calls.at(-1);

    assert.equal(
      call.url,
      "https://api.paisarule.com/owner/settings/"+section
    );

    assert.equal(call.init.method,"GET");
    assert.equal(call.init.redirect,"manual");
  }

  assert.equal(calls.length,4);
});

test("PUT preserves exact HMAC and body contract",async()=>{

  const {handle,calls} = fixture();

  const body = JSON.stringify({
    address:"Synthetic Test Address",
    phone:"",
    email:"",
    gst:"",
    revision:0
  });

  const result = await handle(
    request({
      method:"PUT",
      headers:{
        authorization,
        "Content-Type":"application/json"
      },
      body
    }),
    env
  );

  assert.equal(result.status,200);
  assert.equal(calls.length,1);

  const {url,init} = calls[0];

  assert.equal(
    url,
    "https://api.paisarule.com/owner/settings/business"
  );

  assert.equal(
    Buffer.from(init.body).toString("utf8"),
    body
  );

  const headers = new Headers(init.headers);

  const bodyHash = createHash("sha256")
    .update(body)
    .digest("hex");

  assert.equal(
    headers.get("X-Paisarule-Settings-Body-Sha256"),
    bodyHash
  );

  const canonical = JSON.stringify([
    "PAISARULE_SETTINGS_GATEWAY_V1",
    "PUT",
    "/owner/settings/business",
    authorization,
    headers.get("X-Paisarule-Settings-Time"),
    headers.get("X-Paisarule-Settings-Nonce"),
    bodyHash
  ]);

  const expected = createHmac(
    "sha256",
    Buffer.from(
      env.PAISARULE_SETTINGS_GATEWAY_SECRET_HEX,
      "hex"
    )
  ).update(canonical).digest("hex");

  assert.equal(
    headers.get("X-Paisarule-Settings-Signature"),
    expected
  );
});

test("invalid content type denied",async()=>{

  const {handle,calls} = fixture();

  const result = await handle(
    request({
      method:"PUT",
      headers:{
        authorization,
        "Content-Type":"text/plain"
      },
      body:"test"
    }),
    env
  );

  assert.equal(result.status,415);
  assert.equal(calls.length,0);
});

test("business payload limit preserved",async()=>{

  const {handle,calls} = fixture();

  const result = await handle(
    request({
      method:"PUT",
      headers:{
        authorization,
        "Content-Type":"application/json"
      },
      body:JSON.stringify({
        address:"x".repeat(33000)
      })
    }),
    env
  );

  assert.equal(result.status,413);
  assert.equal(calls.length,0);
});

test("missing Cloudflare client IP is denied",async()=>{

  const {handle,calls} = fixture();

  const req = request({headers:{authorization}});

  req.headers.delete("CF-Connecting-IP");

  const result = await handle(req,env);

  assert.equal(result.status,403);
  assert.equal(calls.length,0);
});

test("invalid Cloudflare IP values are denied",async()=>{

  const {handle,calls} = fixture();

  for(const ip of [
    "999.1.1.1",
    "192.0.2.1,192.0.2.2",
    "not-an-ip",
    "2001:::1"
  ]) {

    const req = request({
      headers:{
        authorization,
        "CF-Connecting-IP":ip
      }
    });

    assert.equal(
      (await handle(req,env)).status,403
    );
  }

  assert.equal(calls.length,0);
});

test("valid IPv6 edge address accepted",async()=>{

  const {handle,calls} = fixture();

  const result = await handle(
    request({
      headers:{
        authorization,
        "CF-Connecting-IP":"2001:db8::1"
      }
    }),
    env
  );

  assert.equal(result.status,200);
  assert.equal(calls.length,1);
});

function responseFixture(makeResponse) {

  return createNativeSettingsGateway({

    existingFetch:async()=>
      new Response(null,{status:404}),

    upstreamFetch:async()=>makeResponse()
  });
}

test("oversized declared response denied",async()=>{

  const handle = responseFixture(
    ()=>new Response("{}",{
      status:200,
      headers:{
        "Content-Type":"application/json",
        "Content-Length":"32769"
      }
    })
  );

  const result = await handle(
    request({headers:{authorization}}),env
  );

  assert.equal(result.status,503);
});

test("oversized streamed business response denied",async()=>{

  const handle = responseFixture(
    ()=>new Response(
      JSON.stringify({
        success:true,
        data:"a".repeat(33000)
      }),
      {
        status:200,
        headers:{
          "Content-Type":"application/json"
        }
      }
    )
  );

  const result = await handle(
    request({headers:{authorization}}),env
  );

  assert.equal(result.status,503);
});

test("bounded photo response remains unchanged",async()=>{

  const payload = JSON.stringify({
    success:true,
    section:"BRANCH",
    data:{
      officePhotos:[
        "data:image/png;base64,"+
        "A".repeat(1024*1024)
      ]
    }
  });

  const handle = responseFixture(
    ()=>new Response(payload,{
      status:200,
      headers:{
        "Content-Type":"application/json"
      }
    })
  );

  const result = await handle(
    request({
      url:base+"/native/v1/owner/settings/branch",
      headers:{authorization}
    }),
    env
  );

  assert.equal(result.status,200);
  assert.equal(await result.text(),payload);
});