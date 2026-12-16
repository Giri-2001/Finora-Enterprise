"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");

const {
  mountNativeAccountIpc,
  CHANNELS
}=require("./nativeAccountIpc.cjs");

const {
  createNativeOwnerHttpsClient
}=require("../client/nativeOwnerHttpsClient.R134.cjs");

const cancelChannel=
  "paisarule:account:recovery-cancel";

function fixture(){

  let clears=0;
  let requests=0;
  let finish;

  const handlers=new Map();

  const frame={
    url:"paisarule-app://app/index.html"
  };

  const webContents={
    mainFrame:frame,
    isDestroyed:()=>false
  };

  const event={
    sender:webContents,
    senderFrame:frame
  };

  const client=createNativeOwnerHttpsClient({

    enabled:true,

    testOnly:true,

    fetchImpl:async()=>{

      throw Error("NETWORK_NOT_EXPECTED");
    }
  });

  const flow={

    clear(){
      clears++;
    },

    execute(){

      requests++;

      return new Promise(resolve=>{

        finish=()=>resolve({

          code:200,

          data:{

            status:"VERIFIED"
          }
        });
      });
    }
  };

  const mounted=mountNativeAccountIpc({

    ipcMain:{

      handle(channel,handler){

        handlers.set(channel,handler);
      },

      removeHandler(channel){

        handlers.delete(channel);
      }
    },

    webContents,

    transport:{

      async execute(){

        throw Error("NETWORK_NOT_EXPECTED");
      }
    },

    integratedFlow:flow,

    accountSessionAllowed:()=>true,

    acquireAccountOperation:()=>
      client.tryAcquireAccountOperation()
  });

  return {

    mounted,
    handlers,
    client,
    event,

    clears:()=>clears,

    requests:()=>requests,

    finish:()=>finish(),

    cancel:(...args)=>
      handlers.get(cancelChannel)(
        event,...args
      ),

    request:()=>
      handlers.get(
        CHANNELS.RECOVERY_REQUEST
      )(event,{})
  };
}

test("Exact nine integrated handlers",()=>{

  const f=fixture();

  assert.equal(
    Object.keys(CHANNELS).length,8
  );

  assert.deepEqual(

    [...f.handlers.keys()].sort(),

    [
      ...Object.values(CHANNELS),
      cancelChannel
    ].sort()
  );

  f.mounted.dispose();
});

test("Cancellation clears the integrated private flow",async()=>{

  const f=fixture();

  const response=await f.cancel();

  assert.equal(response.code,200);

  assert.equal(
    response.data.status,
    "RECOVERY_CANCELLED"
  );

  assert.equal(f.clears(),1);

  assert.equal(f.requests(),0);

  f.mounted.dispose();
});

test("Cancellation rejects unexpected arguments",async()=>{

  const f=fixture();

  const response=await f.cancel({});

  assert.equal(response.code,400);

  assert.equal(f.clears(),0);

  f.mounted.dispose();
});

test("Cancellation rejects untrusted frames",async()=>{

  const f=fixture();

  const response=await f.handlers.get(
    cancelChannel
  )({

    ...f.event,

    senderFrame:{

      url:"paisarule-app://app/index.html"
    }
  });

  assert.equal(response.code,403);

  assert.equal(f.clears(),0);

  f.mounted.dispose();
});

test("Cancellation rejects external origins",async()=>{

  const f=fixture();

  f.event.senderFrame.url=
    "https://example.com/";

  const response=await f.cancel();

  assert.equal(response.code,403);

  assert.equal(f.clears(),0);

  f.mounted.dispose();
});

test("Registration route cannot cancel recovery",async()=>{

  const f=fixture();

  f.event.senderFrame.url=
    "paisarule-app://app/business-registration/";

  const response=await f.cancel();

  assert.equal(response.code,403);

  assert.equal(f.clears(),0);

  f.mounted.dispose();
});

test("Late response rejected after cancellation",async()=>{

  const f=fixture();

  const pending=f.request();

  assert.equal(f.requests(),1);

  await f.cancel();

  f.finish();

  const response=await pending;

  assert.equal(response.code,403);

  assert.equal(
    response.data.status,
    "ACCOUNT_CONTEXT_CHANGED"
  );

  f.mounted.dispose();
});

test("Cancellation retains pending operation lease",async()=>{

  const f=fixture();

  const pending=f.request();

  await f.cancel();

  const login=await f.client.login();

  assert.equal(
    login.status,
    "REQUEST_IN_PROGRESS"
  );

  assert.equal(
    f.client.tryAcquireAccountOperation(),
    null
  );

  f.finish();

  await pending;

  const release=
    f.client.tryAcquireAccountOperation();

  assert.equal(typeof release,"function");

  release();

  f.mounted.dispose();
});

test("Repeated cancellation never initiates HTTP",async()=>{

  const f=fixture();

  await f.cancel();

  await f.cancel();

  assert.equal(f.clears(),2);

  assert.equal(f.requests(),0);

  f.mounted.dispose();
});

test("Disposal removes all nine handlers",()=>{

  const f=fixture();

  f.mounted.dispose();

  assert.equal(f.handlers.size,0);
});