"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const fs=require("node:fs");

const path=require("node:path");

const vm=require("node:vm");

const {
  createNativeOwnerHttpsClient
}=require(
  "../client/nativeOwnerHttpsClient.R134.cjs"
);

const source=fs.readFileSync(

  path.join(

    __dirname,

    "../client/nativeOwnerHttpsClient.R134.cjs"
  ),

  "utf8"
);

const shell=fs.readFileSync(

  path.join(

    __dirname,

    "../windows-cloud/cloudShell.cjs"
  ),

  "utf8"
);

const preload=fs.readFileSync(

  path.join(

    __dirname,

    "../windows-cloud/preload.cjs"
  ),

  "utf8"
);

function clientFixture(enabled=true) {

  let calls=0;

  const client=createNativeOwnerHttpsClient({

    enabled,

    testOnly:true,

    fetchImpl:async()=>{

      calls++;

      throw Error(
        "UNEXPECTED_NETWORK_REQUEST"
      );
    }
  });

  return {

    client,

    calls:()=>calls
  };
}

function evaluatePrivateState(
  overrides={}
) {

  const match=source.match(

    /function canStartAccountOperation\(\) \{([\s\S]*?)\n  \}/
  );

  assert.ok(match);

  const context={

    enabled:true,

    pending:false,

    token:null,

    identity:null,

    recovery:null,

    challenge:null,

    sessionEvents:null,

    ...overrides
  };

  return vm.runInNewContext(

    "(function(){"+match[1]+"})()",

    context
  );
}

test("Fresh enabled owner client allows local signed-out state",()=>{

  const f=clientFixture();

  assert.equal(

    f.client.canStartAccountOperation(),

    true
  );

  assert.equal(f.calls(),0);
});

test("Disabled owner client denies account authority",()=>{

  const f=clientFixture(false);

  assert.equal(

    f.client.canStartAccountOperation(),

    false
  );

  assert.equal(f.calls(),0);
});

test("Authority returns boolean only",()=>{

  const f=clientFixture();

  assert.equal(

    typeof f.client.canStartAccountOperation(),

    "boolean"
  );
});

test("Private token blocks account operation",()=>{

  assert.equal(

    evaluatePrivateState({

      token:"synthetic-private-token"
    }),

    false
  );
});

test("Existing owner identity blocks account operation",()=>{

  assert.equal(

    evaluatePrivateState({

      identity:{ownerId:"synthetic"}
    }),

    false
  );
});

test("Pending owner operation blocks account operation",()=>{

  assert.equal(

    evaluatePrivateState({

      pending:true
    }),

    false
  );
});

test("Remote logout recovery blocks account operation",()=>{

  assert.equal(

    evaluatePrivateState({

      recovery:{}
    }),

    false
  );
});

test("Remote recovery challenge blocks account operation",()=>{

  assert.equal(

    evaluatePrivateState({

      challenge:{}
    }),

    false
  );
});

test("Existing session events block account operation",()=>{

  assert.equal(

    evaluatePrivateState({

      sessionEvents:{}
    }),

    false
  );
});

test("Fully empty private state allows local authority",()=>{

  assert.equal(

    evaluatePrivateState(),

    true
  );
});

test("Owner session authority not exposed to renderer",()=>{

  assert.equal(

    preload.includes(
      "canStartAccountOperation"
    ),

    false
  );
});

test("Permanent shell uses private authority but release remains locked",()=>{

  assert.ok(

    shell.includes(
      "client.canStartAccountOperation() === true"
    )
  );

  assert.ok(

    shell.includes(
      "const accountReleaseApproved = false;"
    )
  );

  assert.ok(

    shell.includes(
      "accountReleaseApproved &&"
    )
  );
});