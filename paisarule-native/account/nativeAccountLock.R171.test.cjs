"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {

  createNativeOwnerHttpsClient

}=require(
  "../client/nativeOwnerHttpsClient.R134.cjs"
);

const {

  mountNativeAccountIpc,

  CHANNELS

}=require("./nativeAccountIpc.cjs");

function fixture() {

  let networkCalls=0;

  const client=createNativeOwnerHttpsClient({

    enabled:true,

    testOnly:true,

    fetchImpl:async()=>{

      networkCalls++;

      throw Error("UNEXPECTED_NETWORK");
    }
  });

  return {

    client,

    networkCalls:()=>networkCalls
  };
}

function ipcFixture(execute) {

  const f=fixture();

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

    accountSessionAllowed:()=>
      f.client.canStartAccountOperation(),

    acquireAccountOperation:()=>
      f.client.tryAcquireAccountOperation(),

    transport:{execute}
  });

  return {

    ...f,

    mounted,

    invoke() {

      return handlers.get(

        CHANNELS.RECOVERY_REQUEST

      )({

        sender:webContents,

        senderFrame:frame

      },{});
    }
  };
}

test("Private account lock can be acquired",()=>{

  const f=fixture();

  const release=
    f.client.tryAcquireAccountOperation();

  assert.equal(typeof release,"function");

  release();
});

test("Second account lock denied",()=>{

  const f=fixture();

  const release=
    f.client.tryAcquireAccountOperation();

  assert.equal(

    f.client.tryAcquireAccountOperation(),

    null
  );

  release();
});

test("Account lock released safely",()=>{

  const f=fixture();

  const release=
    f.client.tryAcquireAccountOperation();

  release();

  const second=
    f.client.tryAcquireAccountOperation();

  assert.equal(typeof second,"function");

  second();
});

test("Old release cannot clear newer account lock",()=>{

  const f=fixture();

  const first=
    f.client.tryAcquireAccountOperation();

  first();

  const second=
    f.client.tryAcquireAccountOperation();

  first();

  assert.equal(

    f.client.tryAcquireAccountOperation(),

    null
  );

  second();
});

for (const operation of [

  "login",

  "verifySession",

  "touchSession",

  "logout",

  "sendRemoteLogoutOtp",

  "verifyRemoteLogoutOtp"

]) {

  test(

    "Account lock blocks "+operation,

    async()=>{

      const f=fixture();

      const release=
        f.client.tryAcquireAccountOperation();

      const result=
        await f.client[operation]();

      assert.equal(

        result.status,

        "REQUEST_IN_PROGRESS"
      );

      assert.equal(f.networkCalls(),0);

      release();
    }
  );
}

test("Pending IPC account request blocks owner login",async()=>{

  let finish;

  const f=ipcFixture(

    ()=>new Promise(resolve=>{

      finish=()=>resolve({

        code:200,

        data:{success:true}
      });
    })
  );

  const pending=f.invoke();

  const result=await f.client.login();

  assert.equal(

    result.status,

    "REQUEST_IN_PROGRESS"
  );

  assert.equal(f.networkCalls(),0);

  finish();

  await pending;

  const release=
    f.client.tryAcquireAccountOperation();

  assert.equal(typeof release,"function");

  release();

  f.mounted.dispose();
});

test("IPC transport exception releases owner lock",async()=>{

  const f=ipcFixture(async()=>{

    throw Error("SYNTHETIC_FAILURE");
  });

  const result=await f.invoke();

  assert.equal(result.code,503);

  const release=
    f.client.tryAcquireAccountOperation();

  assert.equal(typeof release,"function");

  release();

  f.mounted.dispose();
});

test("Existing account lease blocks new IPC request",async()=>{

  let calls=0;

  const f=ipcFixture(async()=>{

    calls++;

    return {

      code:200,

      data:{success:true}
    };
  });

  const release=
    f.client.tryAcquireAccountOperation();

  const result=await f.invoke();

  assert.equal(result.code,409);

  assert.equal(calls,0);

  release();

  f.mounted.dispose();
});

test("IPC disposal does not prematurely release pending lock",async()=>{

  let finish;

  const f=ipcFixture(

    ()=>new Promise(resolve=>{

      finish=()=>resolve({

        code:200,

        data:{success:true}
      });
    })
  );

  const pending=f.invoke();

  f.mounted.dispose();

  assert.equal(

    f.client.tryAcquireAccountOperation(),

    null
  );

  finish();

  await pending;

  const release=
    f.client.tryAcquireAccountOperation();

  assert.equal(typeof release,"function");

  release();
});