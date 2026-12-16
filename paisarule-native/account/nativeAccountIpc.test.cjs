"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {

  CHANNELS,

  mountNativeAccountIpc

} = require("./nativeAccountIpc.cjs");

const LOGIN =
  "paisarule-app://app/index.html";

const REGISTRATION =
  "paisarule-app://app/business-registration/";

function fixture({

  url = LOGIN,

  allowed = true,

  execute

} = {}) {

  const handlers = new Map();

  const calls = [];

  const frame = {url};

  const webContents = {

    mainFrame:frame,

    isDestroyed:()=>false
  };

  const event = {

    sender:webContents,

    senderFrame:frame
  };

  let sessionAllowed = allowed;

  const mounted = mountNativeAccountIpc({

    ipcMain:{

      handle(channel,handler) {

        handlers.set(channel,handler);
      },

      removeHandler(channel) {

        handlers.delete(channel);
      }
    },

    webContents,

    accountSessionAllowed:
      ()=>sessionAllowed,

    transport:{

      async execute(...args) {

        calls.push(args);

        if (execute) {

          return execute(...args);
        }

        return {

          code:200,

          data:{

            success:true,

            status:"SYNTHETIC",

            bearerToken:"a".repeat(64)
          }
        };
      }
    }
  });

  return {

    handlers,

    calls,

    frame,

    event,

    mounted,

    denySession() {

      sessionAllowed = false;
    },

    invoke(operation,...args) {

      return handlers.get(

        CHANNELS[operation]

      )(event,...args);
    }
  };
}

test("Eight fixed IPC handlers",()=>{

  const f = fixture();

  assert.equal(f.handlers.size,8);

  f.mounted.dispose();
});

test("Recovery request reaches transport",async()=>{

  const f = fixture();

  const result = await f.invoke(

    "RECOVERY_REQUEST",

    {}
  );

  assert.equal(f.calls.length,1);

  assert.equal(

    f.calls[0][0],

    "RECOVERY_REQUEST"
  );

  assert.equal(

    result.data.status,

    "ACCOUNT_RESPONSE_PROJECTION_PENDING"
  );

  assert.equal(

    JSON.stringify(result).includes(
      "bearerToken"
    ),

    false
  );

  f.mounted.dispose();
});

test("Registration route isolated",async()=>{

  const f = fixture({

    url:REGISTRATION
  });

  await f.invoke(

    "REGISTRATION_INTENT",

    {}
  );

  assert.equal(f.calls.length,1);

  const result = await f.invoke(

    "RECOVERY_REQUEST",

    {}
  );

  assert.equal(result.code,403);

  assert.equal(f.calls.length,1);

  f.mounted.dispose();
});

test("Login cannot submit registration",async()=>{

  const f = fixture();

  const result = await f.invoke(

    "REGISTRATION_SUBMIT",

    {}
  );

  assert.equal(result.code,403);

  assert.equal(f.calls.length,0);

  f.mounted.dispose();
});

test("Signed-out authority required",async()=>{

  const f = fixture({

    allowed:false
  });

  const result = await f.invoke(

    "RECOVERY_REQUEST",

    {}
  );

  assert.equal(

    result.data.status,

    "ACCOUNT_SESSION_NOT_ALLOWED"
  );

  assert.equal(f.calls.length,0);

  f.mounted.dispose();
});

test("External renderer denied",async()=>{

  const f = fixture({

    url:"https://paisarule.com/"
  });

  const result = await f.invoke(

    "RECOVERY_REQUEST",

    {}
  );

  assert.equal(result.code,403);

  assert.equal(f.calls.length,0);

  f.mounted.dispose();
});

test("Untrusted webContents denied",async()=>{

  const f = fixture();

  const result = await f.handlers.get(

    CHANNELS.RECOVERY_REQUEST

  )({

    ...f.event,

    sender:{}

  },{});

  assert.equal(result.code,403);

  assert.equal(f.calls.length,0);

  f.mounted.dispose();
});

test("Subframe denied",async()=>{

  const f = fixture();

  const result = await f.handlers.get(

    CHANNELS.RECOVERY_REQUEST

  )({

    ...f.event,

    senderFrame:{url:LOGIN}

  },{});

  assert.equal(result.code,403);

  assert.equal(f.calls.length,0);

  f.mounted.dispose();
});

test("Unexpected arguments denied",async()=>{

  const f = fixture();

  const result = await f.invoke(

    "RECOVERY_REQUEST",

    {},

    "unexpected"
  );

  assert.equal(result.code,400);

  assert.equal(f.calls.length,0);

  f.mounted.dispose();
});

test("Missing registration bearer denied",async()=>{

  const f = fixture({

    url:REGISTRATION
  });

  const result = await f.invoke(

    "REGISTRATION_SEND",

    {}
  );

  assert.equal(result.code,400);

  assert.equal(f.calls.length,0);

  f.mounted.dispose();
});

test("Concurrent account operations denied",async()=>{

  let finish;

  const f = fixture({

    execute:()=>new Promise(resolve=>{

      finish=()=>resolve({

        code:200,

        data:{success:true}
      });
    })
  });

  const first = f.invoke(

    "RECOVERY_REQUEST",

    {}
  );

  const second = await f.invoke(

    "RECOVERY_REQUEST",

    {}
  );

  assert.equal(second.code,409);

  assert.equal(f.calls.length,1);

  finish();

  await first;

  f.mounted.dispose();
});

test("Navigation invalidates pending response",async()=>{

  let finish;

  const f = fixture({

    execute:()=>new Promise(resolve=>{

      finish=()=>resolve({

        code:200,

        data:{success:true}
      });
    })
  });

  const pending = f.invoke(

    "RECOVERY_REQUEST",

    {}
  );

  f.frame.url=REGISTRATION;

  finish();

  const result = await pending;

  assert.equal(

    result.data.status,

    "ACCOUNT_CONTEXT_CHANGED"
  );

  f.mounted.dispose();
});

test("Renderer generation change rejects response",async()=>{

  let finish;

  const f = fixture({

    execute:()=>new Promise(resolve=>{

      finish=()=>resolve({

        code:200,

        data:{success:true}
      });
    })
  });

  const pending = f.invoke(

    "RECOVERY_REQUEST",

    {}
  );

  f.mounted.invalidateRenderer();

  finish();

  assert.equal(

    (await pending).data.status,

    "ACCOUNT_CONTEXT_CHANGED"
  );

  f.mounted.dispose();
});

test("New active session blocks pending response",async()=>{

  let finish;

  const f = fixture({

    execute:()=>new Promise(resolve=>{

      finish=()=>resolve({

        code:200,

        data:{success:true}
      });
    })
  });

  const pending = f.invoke(

    "RECOVERY_REQUEST",

    {}
  );

  f.denySession();

  finish();

  assert.equal(

    (await pending).data.status,

    "ACCOUNT_CONTEXT_CHANGED"
  );

  f.mounted.dispose();
});

test("Malformed transport response denied",async()=>{

  const f = fixture({

    execute:async()=>null
  });

  const result = await f.invoke(

    "RECOVERY_REQUEST",

    {}
  );

  assert.equal(

    result.data.status,

    "ACCOUNT_RESPONSE_INVALID"
  );

  f.mounted.dispose();
});

test("Transport exception is sanitized",async()=>{

  const f = fixture({

    execute:async()=>{

      throw Error(
        "PRIVATE_SYNTHETIC_ERROR"
      );
    }
  });

  const result = await f.invoke(

    "RECOVERY_REQUEST",

    {}
  );

  assert.equal(result.code,503);

  assert.equal(

    JSON.stringify(result).includes(
      "PRIVATE_SYNTHETIC_ERROR"
    ),

    false
  );

  f.mounted.dispose();
});

test("Dispose removes all handlers",()=>{

  const f = fixture();

  f.mounted.dispose();

  f.mounted.dispose();

  assert.equal(f.handlers.size,0);
});

test("Default authority denies account operations",async()=>{

  const handlers = new Map();

  const frame = {url:LOGIN};

  const webContents = {

    mainFrame:frame,

    isDestroyed:()=>false
  };

  const mounted = mountNativeAccountIpc({

    webContents,

    ipcMain:{

      handle(name,handler) {

        handlers.set(name,handler);
      },

      removeHandler(name) {

        handlers.delete(name);
      }
    }
  });

  const result = await handlers.get(

    CHANNELS.RECOVERY_REQUEST

  )({

    sender:webContents,

    senderFrame:frame

  },{});

  assert.equal(result.code,403);

  mounted.dispose();
});