"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {
  createOwnerAuthServerBinding
}=require("../ownerAuthServerBinding.R115.js");

const {
  SEND,
  VERIFY,
  EVENTS
}=require("./remoteLogoutGatewayCore.R104.js");

test("Remote Logout disabled by default",async()=>{

  const binding=createOwnerAuthServerBinding({

    env:{}
  });

  assert.equal(

    binding.remoteLogoutEnabled,

    false
  );

  assert.equal(

    await binding.startRemoteLogout(),

    false
  );

  assert.equal(

    binding.remoteLogoutStatus().enabled,

    false
  );

  await binding.stopRemoteLogout();
});

test("Remote release cannot bypass Railway identity",()=>{

  assert.throws(

    ()=>createOwnerAuthServerBinding({

      env:{

        PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED:"1"
      }
    }),

    /REMOTE_LOGOUT_RELEASE_GATE_DENIED/
  );
});

test("Unknown Railway identity cannot enable remote logout",()=>{

  assert.throws(

    ()=>createOwnerAuthServerBinding({

      env:{

        RAILWAY_PROJECT_ID:"invalid",

        RAILWAY_ENVIRONMENT_ID:"invalid",

        RAILWAY_SERVICE_ID:"invalid",

        PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED:"1"
      }
    }),

    /REMOTE_LOGOUT_RELEASE_GATE_DENIED/
  );
});

test("Disabled remote routes are unavailable",async()=>{

  const binding=createOwnerAuthServerBinding({

    env:{}
  });

  for(const path of [SEND,VERIFY,EVENTS]){

    const req={

      url:path,

      method:path===EVENTS?"GET":"POST"
    };

    const headers={};

    const res={

      statusCode:200,

      setHeader(key,value){

        headers[key.toLowerCase()]=value;
      },

      end(value){

        this.body=JSON.parse(value);
      }
    };

    const handled=await binding.handle(

      req,

      res
    );

    assert.equal(handled,true);

    assert.equal(res.statusCode,404);

    assert.equal(res.body.status,"NOT_FOUND");

    assert.equal(

      headers["cache-control"],

      "no-store"
    );
  }
});

test("Disabled runtime never connects listener",async()=>{

  let connections=0;

  const binding=createOwnerAuthServerBinding({

    env:{},

    async connectRemoteListener(){

      connections++;

      throw Error("UNEXPECTED_CONNECTION");
    }
  });

  await binding.startRemoteLogout();

  await binding.stopRemoteLogout();

  assert.equal(connections,0);
});

test("Feature flag must be exact approved value",()=>{

  const binding=createOwnerAuthServerBinding({

    env:{

      PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED:"true"
    }
  });

  assert.equal(binding.remoteLogoutEnabled,false);
});