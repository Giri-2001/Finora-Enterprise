import test from "node:test";
import assert from "node:assert/strict";

import {
  createNativeSettingsRouter
} from "./nativeSettingsRouter.R199.mjs";

import verifierModule
  from "../../paisarule-api/paisaruleSettingsGatewayVerifier.D521.js";

import sessionModule
  from "../../paisarule-api/paisaruleSettingsSessionAdapter.D521.js";

const {
  createSettingsGatewayVerifier
} = verifierModule;

const {
  createSettingsSessionAdapter
} = sessionModule;

const base =
  "https://native-api.paisarule.com/native/v1";

const auth = "Bearer " + "a".repeat(64);

const secret = "b".repeat(64);

const enabled = {
  PAISARULE_NATIVE_ENABLED:"1",
  PAISARULE_NATIVE_SETTINGS_RELEASE_APPROVED:"1",
  PAISARULE_SETTINGS_GATEWAY_SECRET_HEX:secret
};

function request(path,{
  method="GET",
  body,
  headers={}
}={}) {

  const req = new Request(base+path,{
    method,
    headers:{
      Authorization:auth,
      ...headers
    },
    ...(body === undefined ? {} : {body})
  });

  req.headers.set("CF-Connecting-IP","192.0.2.10");
Object.defineProperty(req,"cf",{
    value:{colo:"BOM"}
  });

  return req;
}

function fixture() {

  const calls = [];
  const delegated = [];
  const admitted = new Set();

  const verifier = createSettingsGatewayVerifier({
    secretHex:secret,

    nonceAdmission:{
      async admit({nonceKey}) {

        if(admitted.has(nonceKey)) {
          return false;
        }

        admitted.add(nonceKey);
        return true;
      }
    }
  });

  const handle = createNativeSettingsRouter({

    existingFetch:async (req,env,ctx)=>{

      delegated.push({req,env,ctx});

      return new Response(
        JSON.stringify({previous:true}),
        {status:200}
      );
    },

    upstreamFetch:async (url,init)=>{

      const headers = Object.fromEntries(
        new Headers(init.headers).entries()
      );

      const rawHeaders =
        Object.entries(headers).flat();

      const req = {
        method:init.method,
        url:new URL(url).pathname,
        headers,
        rawHeaders
      };

      const body = Buffer.from(
        init.body ?? []
      );

      const verified =
        await verifier.verifyGateway(req);

      const bodyVerified =
        verifier.verifyRequestBody(req,body);

      calls.push({
        url,init,req,body,
        verified,bodyVerified
      });

      return new Response(
        JSON.stringify({
          success:verified && bodyVerified
        }),
        {
          status:verified && bodyVerified
            ? 200 : 403,
          headers:{
            "Content-Type":"application/json"
          }
        }
      );
    }
  });

  return {
    handle,calls,delegated,verifier
  };
}

test("existing native operations delegate unchanged",
async()=>{

  const {handle,calls,delegated}=fixture();

  const paths=[
    "/owner/auth/login",
    "/owner/auth/session",
    "/owner/auth/session/touch",
    "/owner/auth/session/logout",
    "/owner/auth/remote-logout/send",
    "/owner/auth/remote-logout/verify",
    "/owner/auth/session/events",
    "/owner/auth/recovery/request",
    "/owner/auth/recovery/verify",
    "/owner/auth/recovery/reset",
    "/health"
  ];

  const ctx={marker:"test"};

  for(const path of paths) {

    const req=request(path);

    const response=await handle(req,enabled,ctx);

    assert.equal(response.status,200);

    assert.equal(delegated.at(-1).req,req);
    assert.equal(delegated.at(-1).env,enabled);
    assert.equal(delegated.at(-1).ctx,ctx);
  }

  assert.equal(delegated.length,paths.length);
  assert.equal(calls.length,0);
});

test("Settings remain disabled without release flag",
async()=>{

  const {handle,calls}=fixture();

  const response=await handle(
    request("/owner/settings/business"),
    {
      PAISARULE_NATIVE_ENABLED:"1"
    }
  );

  assert.equal(response.status,503);
  assert.equal(calls.length,0);
});

test("global native disable blocks Settings",
async()=>{

  const {handle,calls}=fixture();

  const response=await handle(
    request("/owner/settings/business"),
    {
      ...enabled,
      PAISARULE_NATIVE_ENABLED:"0"
    }
  );

  assert.equal(response.status,503);
  assert.equal(calls.length,0);
});

test("unknown Settings routes cannot fall through",
async()=>{

  const {handle,calls,delegated}=fixture();

  for(const path of [
    "/owner/settings",
    "/owner/settings/gold-storage",
    "/owner/settings/gold-custody",
    "/owner/settings/unknown",
    "/owner/settings/business?scope=invalid"
  ]) {

    const response=await handle(
      request(path),enabled
    );

    assert.equal(response.status,404);
  }

  assert.equal(calls.length,0);
  assert.equal(delegated.length,0);
});

test("all four reads pass actual server HMAC verifier",
async()=>{

  const {handle,calls}=fixture();

  for(const section of [
    "business","branch","profile","numbering"
  ]) {

    const response=await handle(
      request("/owner/settings/"+section),
      enabled
    );

    assert.equal(response.status,200);

    assert.equal(calls.at(-1).verified,true);
    assert.equal(calls.at(-1).bodyVerified,true);

    assert.equal(
      calls.at(-1).url,
      "https://api.paisarule.com/owner/settings/"+section
    );
  }

  assert.equal(calls.length,4);
});

test("all four saves pass actual server HMAC verifier",
async()=>{

  const {handle,calls}=fixture();

  const payloads={
    business:{
      address:"Synthetic address",
      phone:"",
      email:"",
      gst:"",
      revision:0
    },
    branch:{
      officePhotos:[],
      revision:0
    },
    profile:{
      ownerPhotos:[],
      revision:0
    },
    numbering:{
      startingCustomerNumber:1
    }
  };

  for(const [section,payload] of
    Object.entries(payloads)) {

    const body=JSON.stringify(payload);

    const response=await handle(
      request("/owner/settings/"+section,{
        method:"PUT",
        body,
        headers:{
          "Content-Type":"application/json"
        }
      }),
      enabled
    );

    assert.equal(response.status,200);
    assert.equal(calls.at(-1).verified,true);
    assert.equal(calls.at(-1).bodyVerified,true);

    assert.equal(
      calls.at(-1).body.toString("utf8"),
      body
    );
  }

  assert.equal(calls.length,4);
});

test("existing verifier denies replayed signature",
async()=>{

  const {handle,calls,verifier}=fixture();

  await handle(
    request("/owner/settings/business"),
    enabled
  );

  const req=calls[0].req;

  assert.equal(
    await verifier.verifyGateway(req),
    false
  );
});

test("existing verifier rejects modified body",
async()=>{

  const {handle,calls,verifier}=fixture();

  await handle(
    request("/owner/settings/business",{
      method:"PUT",
      headers:{
        "Content-Type":"application/json"
      },
      body:JSON.stringify({revision:0})
    }),
    enabled
  );

  assert.equal(
    verifier.verifyRequestBody(
      calls[0].req,
      Buffer.from('{"revision":1}')
    ),
    false
  );
});

test("server session adapter uses bearer-derived scope",
async()=>{

  const {handle,calls}=fixture();

  await handle(
    request("/owner/settings/business"),
    enabled
  );

  const identity={
    ownerId:"11111111-1111-4111-8111-111111111111",
    businessId:"22222222-2222-4222-8222-222222222222",
    branchId:"33333333-3333-4333-8333-333333333333"
  };

  const adapter=createSettingsSessionAdapter({

    sessionValidator:{

      async handle(req,res) {

        assert.equal(
          req.url,"/owner/auth/session"
        );

        assert.equal(
          req.headers.authorization,auth
        );

        res.statusCode=200;

        res.end(JSON.stringify({
          success:true,
          status:"OWNER_SESSION_VALID",
          role:"OWNER",
          ...identity
        }));

        return true;
      }
    }
  });

  const scope=await adapter.authenticateOwner(
    calls[0].req
  );

  assert.equal(scope.ownerId,identity.ownerId);
  assert.equal(scope.businessId,identity.businessId);
  assert.equal(scope.branchId,identity.branchId);
});

test("invalid owner session cannot produce Settings scope",
async()=>{

  const {handle,calls}=fixture();

  await handle(
    request("/owner/settings/business"),
    enabled
  );

  const adapter=createSettingsSessionAdapter({

    sessionValidator:{

      async handle(req,res) {

        res.statusCode=401;

        res.end(JSON.stringify({
          success:false,
          status:"SESSION_INVALID"
        }));

        return true;
      }
    }
  });

  assert.equal(
    await adapter.authenticateOwner(calls[0].req),
    null
  );
});

test("branch photo transport preserves large JSON body",
async()=>{

  const {handle,calls}=fixture();

  const body=JSON.stringify({
    officePhotos:[
      "data:image/png;base64,"+
        "A".repeat(1024*1024)
    ],
    revision:0
  });

  const response=await handle(
    request("/owner/settings/branch",{
      method:"PUT",
      body,
      headers:{
        "Content-Type":"application/json"
      }
    }),
    enabled
  );

  assert.equal(response.status,200);
  assert.equal(calls[0].verified,true);
  assert.equal(calls[0].bodyVerified,true);
  assert.equal(calls[0].body.toString("utf8"),body);
});

test("renderer cannot inject signed gateway headers",
async()=>{

  const {handle,calls}=fixture();

  const response=await handle(
    request("/owner/settings/business",{
      headers:{
        "X-Paisarule-Settings-Signature":"invalid"
      }
    }),
    enabled
  );

  assert.equal(response.status,403);
  assert.equal(calls.length,0);
});