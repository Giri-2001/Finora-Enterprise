"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");

const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");

const {
  CHANNELS,
  mountNativeAccountIpc
}=require("./nativeAccountIpc.cjs");

const {
  createAccountHttps
}=require("./nativeAccountHttps.cjs");

const file=path.join(

  __dirname,

  "../windows-cloud/preload.cjs"
);

const preload=fs.readFileSync(file,"utf8");

const match=preload.match(

  /\/\* PAISARULE_NATIVE_ACCOUNT_R165_BEGIN \*\/([\s\S]*?)\/\* PAISARULE_NATIVE_ACCOUNT_R165_END \*\//
);

assert.ok(match);

function fixture() {

  const bridges=new Map();

  const calls=[];

  vm.runInNewContext(match[1],{

    contextBridge:{

      exposeInMainWorld(name,value) {

        bridges.set(name,value);
      }
    },

    ipcRenderer:{

      async invoke(...args) {

        calls.push(args);

        return {

          code:403,

          data:{

            success:false,

            status:"ACCOUNT_SESSION_NOT_ALLOWED"
          }
        };
      }
    }
  });

  return {

    bridge:bridges.get(
      "paisaruleNativeAccount"
    ),

    calls
  };
}

const mapping=[

  [
    "requestRecovery",
    "RECOVERY_REQUEST",
    [{}]
  ],

  [
    "verifyRecovery",
    "RECOVERY_VERIFY",
    [{}]
  ],

  [
    "resetPassword",
    "RECOVERY_RESET",
    [{}]
  ],

  [
    "checkUsername",
    "REGISTRATION_USERNAME",
    ["synthetic01"]
  ],

  [
    "createRegistrationIntent",
    "REGISTRATION_INTENT",
    [{}]
  ],

  [
    "sendRegistrationOtp",
    "REGISTRATION_SEND",
    [{},"synthetic-reference"]
  ],

  [
    "verifyRegistrationOtp",
    "REGISTRATION_VERIFY",
    [{},"synthetic-reference"]
  ]
];

for (const [method,operation,args] of mapping) {

  test("Fixed preload mapping: "+method,async()=>{

    const f=fixture();

    const result=await f.bridge[method](...args);

    assert.equal(f.calls.length,1);

    assert.equal(

      f.calls[0][0],

      CHANNELS[operation]
    );

    assert.deepEqual(

      f.calls[0].slice(1),

      args
    );

    assert.equal(result.code,403);
  });
}

test("Preload exposes no arbitrary IPC sender",()=>{

  const f=fixture();

  assert.equal(
    Object.keys(f.bridge).length,
    7
  );

  assert.equal(
    f.bridge.invoke,
    undefined
  );

  assert.equal(
    f.bridge.submitRegistration,
    undefined
  );

  assert.equal(
    f.bridge.resolveToken,
    undefined
  );

  assert.ok(Object.isFrozen(f.bridge));
});

test("Mounted production boundary stays closed",async()=>{

  const handlers=new Map();

  const frame={

    url:"paisarule-app://app/index.html"
  };

  const webContents={

    mainFrame:frame,

    isDestroyed:()=>false
  };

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

    transport:createAccountHttps({

      enabled:false
    }),

    accountSessionAllowed:()=>false
  });

  assert.equal(handlers.size,8);

  const result=await handlers.get(

    CHANNELS.RECOVERY_REQUEST

  )({

    sender:webContents,

    senderFrame:frame

  },{

    username:"synthetic01",

    email:"synthetic@gmail.com"
  });

  assert.equal(result.code,403);

  assert.equal(

    result.data.status,

    "ACCOUNT_SESSION_NOT_ALLOWED"
  );

  mounted.dispose();

  assert.equal(handlers.size,0);
});

test("Disabled transport cannot send OTP",async()=>{

  const transport=createAccountHttps({

    enabled:false
  });

  const result=await transport.execute(

    "RECOVERY_REQUEST",

    {

      username:"synthetic01",

      email:"synthetic@gmail.com"
    }
  );

  assert.equal(

    result.data.status,

    "ACCOUNT_TRANSPORT_DISABLED"
  );
});