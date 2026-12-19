"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");

const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");

const {
  createNativeAccountFlow
}=require("./nativeAccountFlow.cjs");

const {
  createAccountHttps
}=require("./nativeAccountHttps.cjs");

const {
  mountNativeAccountIpc,
  CHANNELS
}=require("./nativeAccountIpc.cjs");

const {
  createNativeOwnerHttpsClient
}=require(
  "../client/nativeOwnerHttpsClient.R134.cjs"
);

const shell=fs.readFileSync(

  path.join(
    __dirname,
    "../windows-cloud/cloudShell.cjs"
  ),

  "utf8"
);

function fixture() {

  const handlers=new Map();

  const frame={
    url:"paisarule-app://app/index.html"
  };

  const webContents={

    mainFrame:frame,

    isDestroyed:()=>false
  };

  const client=createNativeOwnerHttpsClient({

    enabled:true,

    testOnly:true,

    fetchImpl:async()=>{

      throw Error("NETWORK_NOT_EXPECTED");
    }
  });

  const transport=createAccountHttps({

    enabled:false
  });

  const flow=createNativeAccountFlow({

    transport,

    testOnly:true,

    recoveryGrantLifetimeMs:120000
  });

  const mounted=mountNativeAccountIpc({

    ipcMain:{

      handle(channel,handler) {

        handlers.set(channel,handler);
      },

      removeHandler(channel) {

        handlers.delete(channel);
      }
    },

    webContents,

    transport,

    integratedFlow:flow,

    acquireAccountOperation:()=>
      client.tryAcquireAccountOperation(),

    accountSessionAllowed:()=>false
  });

  return {

    client,

    flow,

    mounted,

    handlers,

    invoke(operation,input) {

      return handlers.get(
        CHANNELS[operation]
      )({

        sender:webContents,

        senderFrame:frame

      },input);
    }
  };
}

test("Permanent shell mounts existing integrated flow",()=>{

  assert.ok(

    shell.includes(
      "const accountFlow = createNativeAccountFlow("
    )
  );

  assert.ok(

    shell.includes(
      "integratedFlow:accountFlow"
    )
  );
});

test("Permanent release enables approved Recovery only",()=>{

  assert.ok(

    shell.includes(
      "const accountReleaseApproved = true;"
    )
  );

  assert.ok(

    shell.includes("enabled:false") &&
    shell.includes("recoveryReleaseApproved:true") &&
    shell.includes("recoveryReleaseApproved:accountReleaseApproved")
  );
});

test("Permanent mount retains mutual operation lock",()=>{

  assert.ok(

    shell.includes(
      "client.tryAcquireAccountOperation()"
    )
  );

  assert.ok(

    shell.includes(
      "client.canStartAccountOperation() === true"
    )
  );
});

test("Eight account operations plus one cancellation handler mounted",()=>{

  const f=fixture();

  assert.equal(Object.keys(CHANNELS).length,8);

  const expectedChannels=[

    ...Object.values(CHANNELS),

    "paisarule:account:recovery-cancel"
  ].sort();

  assert.equal(f.handlers.size,9);

  assert.deepEqual(

    [...f.handlers.keys()].sort(),

    expectedChannels
  );

  f.mounted.dispose();

  assert.equal(f.handlers.size,0);
});

test("Recovery remains blocked by production authority",async()=>{

  const f=fixture();

  const response=await f.invoke(

    "RECOVERY_REQUEST",

    {
      username:"synthetic01",
      email:"synthetic@gmail.com"
    }
  );

  assert.equal(response.code,403);

  assert.equal(

    response.data.status,

    "ACCOUNT_SESSION_NOT_ALLOWED"
  );

  f.mounted.dispose();
});

test("Disabled transport cannot produce recovery success",async()=>{

  const f=fixture();

  const response=await f.flow.execute(

    "RECOVERY_REQUEST",

    {
      username:"synthetic01",
      email:"synthetic@gmail.com"
    }
  );

  assert.equal(response.data.success,false);

  f.mounted.dispose();
});

test("Automatic registration remains blocked",async()=>{

  const f=fixture();

  const response=await f.flow.execute(

    "REGISTRATION_SUBMIT",

    {}
  );

  assert.equal(response.code,503);

  assert.equal(

    response.data.status,

    "AUTOMATIC_REGISTRATION_RELEASE_PENDING"
  );

  f.mounted.dispose();
});

test("Pending owner state denies account acquisition",()=>{

  const file=path.join(

    __dirname,

    "../client/nativeOwnerHttpsClient.R134.cjs"
  );

  const source=fs.readFileSync(file,"utf8");

  const authority=source.match(

    /function canStartAccountOperation\(\) \{([\s\S]*?)\n  \}/
  );

  const acquire=source.match(

    /function tryAcquireAccountOperation\(\) \{([\s\S]*?)\n  \}/
  );

  assert.ok(authority);
  assert.ok(acquire);

  const result=vm.runInNewContext(

    `

    function canStartAccountOperation(){

      ${authority[1]}
    }

    function tryAcquireAccountOperation(){

      ${acquire[1]}
    }

    tryAcquireAccountOperation();

    `,

    {

      enabled:true,

      pending:true,

      token:null,

      identity:null,

      recovery:null,

      challenge:null,

      sessionEvents:null,

      accountLease:null
    }
  );

  assert.equal(result,null);
});

test("Renderer invalidation remains safe after mounting",()=>{

  const f=fixture();

  f.mounted.invalidateRenderer();

  f.mounted.invalidateRenderer();

  f.mounted.dispose();
});

test("Disposal preserves owner client usability",()=>{

  const f=fixture();

  f.mounted.dispose();

  const release=
    f.client.tryAcquireAccountOperation();

  assert.equal(typeof release,"function");

  release();
});