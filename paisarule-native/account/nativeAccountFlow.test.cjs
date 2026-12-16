"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");

const {
  randomUUID,
  randomBytes
}=require("node:crypto");

const {
  createNativeAccountFlow
}=require("./nativeAccountFlow.cjs");

const {
  mountNativeAccountIpc,
  CHANNELS
}=require("./nativeAccountIpc.cjs");

const email="synthetic@gmail.com";

const username="synthetic01";

const intent=randomUUID();

const challenge=randomUUID();

const grant=randomUUID();

const token=randomBytes(32).toString("hex");

function fixture({

  url="paisarule-app://app/index.html",

  override

}={}) {

  const calls=[];

  const handlers=new Map();

  const frame={url};

  const webContents={

    mainFrame:frame,

    isDestroyed:()=>false
  };

  const event={

    sender:webContents,

    senderFrame:frame
  };

  let allowed=true;

  const transport={

    async execute(operation,input,bearer) {

      calls.push({

        operation,

        input,

        bearer
      });

      if (override) {

        const value=await override(

          operation,

          input,

          bearer
        );

        if (value!==undefined) {

          return value;
        }
      }

      switch(operation) {

        case "RECOVERY_REQUEST":

          return {

            code:202,

            data:{

              status:"ACCEPTED",

              challengeId:challenge
            }
          };

        case "RECOVERY_VERIFY":

          return {

            code:200,

            data:{

              status:"VERIFIED",

              challengeId:challenge,

              authorizationId:grant,

              authorizationToken:token
            }
          };

        case "RECOVERY_RESET":

          assert.equal(

            input.authorizationToken,

            token
          );

          return {

            code:200,

            data:{

              status:"RESET",

              notificationAccepted:true,

              secret:token
            }
          };

        case "REGISTRATION_INTENT":

          return {

            code:201,

            data:{

              success:true,

              status:"CREATED",

              registrationIntentId:intent,

              bearerToken:token,

              email,

              expiresInSeconds:900
            }
          };

        case "REGISTRATION_SEND":

          assert.equal(bearer,token);

          return {

            code:200,

            data:{

              success:true,

              status:"OTP_SENT",

              challengeId:challenge
            }
          };

        case "REGISTRATION_VERIFY":

          assert.equal(bearer,token);

          return {

            code:200,

            data:{

              success:true,

              status:"OTP_VERIFIED"
            }
          };

        case "REGISTRATION_USERNAME":

          return {

            code:200,

            data:{

              success:true,

              verified:true,

              username,

              available:true,

              secret:token
            }
          };

        default:

          throw Error("UNEXPECTED_OPERATION");
      }
    }
  };

  const flow=createNativeAccountFlow({

    testOnly:true,

    transport,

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

    accountSessionAllowed:()=>allowed
  });

  return {

    calls,

    frame,

    mounted,

    invoke(operation,...args) {

      return handlers.get(

        CHANNELS[operation]

      )(event,...args);
    },

    denySession() {

      allowed=false;
    }
  };
}

async function recovery(f) {

  const sent=await f.invoke(

    "RECOVERY_REQUEST",

    {username,email}
  );

  assert.equal(sent.data.status,"ACCEPTED");

  return f.invoke(

    "RECOVERY_VERIFY",

    {

      username,

      email,

      challengeId:challenge,

      code:"123456"
    }
  );
}

function resetInput(verified) {

  return {

    username,

    email,

    challengeId:challenge,

    authorizationId:grant,

    authorizationToken:
      verified.data.authorizationToken,

    newPassword:"Synthetic123!",

    confirmPassword:"Synthetic123!"
  };
}

function registrationFixture(options={}) {

  return fixture({

    url:
      "paisarule-app://app/business-registration/",

    ...options
  });
}

test("Production integration remains locked",()=>{

  assert.throws(()=>createNativeAccountFlow({

    transport:{

      execute:async()=>{}
    },

    recoveryGrantLifetimeMs:120000

  }),/ACCOUNT_FLOW_RELEASE_PENDING/);
});

test("Recovery request verify reset through actual IPC",async()=>{

  const f=fixture();

  const verified=await recovery(f);

  assert.equal(
    verified.data.status,
    "VERIFIED"
  );

  assert.notEqual(

    verified.data.authorizationToken,

    token
  );

  const reset=await f.invoke(

    "RECOVERY_RESET",

    resetInput(verified)
  );

  assert.equal(reset.data.status,"RESET");

  assert.equal(f.calls.length,3);

  assert.equal(

    JSON.stringify(reset).includes(token),

    false
  );

  f.mounted.dispose();
});

test("Recovery verification requires challenge",async()=>{

  const f=fixture();

  const response=await f.invoke(

    "RECOVERY_VERIFY",

    {

      username,

      email,

      challengeId:challenge,

      code:"123456"
    }
  );

  assert.equal(response.code,403);

  assert.equal(f.calls.length,0);

  f.mounted.dispose();
});

test("Consumed password grant cannot reset twice",async()=>{

  const f=fixture();

  const verified=await recovery(f);

  const input=resetInput(verified);

  await f.invoke("RECOVERY_RESET",input);

  const duplicate=await f.invoke(

    "RECOVERY_RESET",

    input
  );

  assert.equal(duplicate.data.success,false);

  assert.equal(f.calls.length,3);

  f.mounted.dispose();
});

test("Registration intent send verify through actual IPC",async()=>{

  const f=registrationFixture();

  const created=await f.invoke(

    "REGISTRATION_INTENT",

    {email}
  );

  assert.equal(created.code,201);

  const handle=created.data.bearerToken;

  assert.notEqual(handle,token);

  const sent=await f.invoke(

    "REGISTRATION_SEND",

    {

      registrationIntentId:intent,

      email
    },

    handle
  );

  assert.equal(sent.data.status,"OTP_SENT");

  const verified=await f.invoke(

    "REGISTRATION_VERIFY",

    {

      registrationIntentId:intent,

      email,

      challengeId:challenge,

      otpCode:"123456"
    },

    handle
  );

  assert.equal(

    verified.data.status,

    "OTP_VERIFIED"
  );

  assert.equal(f.calls.length,3);

  f.mounted.dispose();
});

test("Unverified legacy registration submission blocked",async()=>{

  const f=registrationFixture();

  const response=await f.invoke(

    "REGISTRATION_SUBMIT",

    {}
  );

  assert.equal(response.code,503);

  assert.equal(f.calls.length,0);

  f.mounted.dispose();
});

test("Username availability projects verified fields only",async()=>{

  const f=registrationFixture();

  const response=await f.invoke(

    "REGISTRATION_USERNAME",

    username
  );

  assert.equal(response.code,200);

  assert.equal(response.data.available,true);

  assert.equal(

    Object.hasOwn(response.data,"secret"),

    false
  );

  f.mounted.dispose();
});

test("Wrong username response cannot mark available",async()=>{

  const f=registrationFixture({

    override:async()=>({

      code:200,

      data:{

        success:true,

        verified:true,

        username:"different",

        available:true
      }
    })
  });

  const response=await f.invoke(

    "REGISTRATION_USERNAME",

    username
  );

  assert.equal(response.data.success,false);

  f.mounted.dispose();
});

test("Rate-limited username cannot become available",async()=>{

  const f=registrationFixture({

    override:async()=>({

      code:429,

      data:{

        success:false,

        status:"RATE_LIMITED"
      }
    })
  });

  const response=await f.invoke(

    "REGISTRATION_USERNAME",

    username
  );

  assert.equal(response.code,429);

  assert.equal(

    Object.hasOwn(response.data,"available"),

    false
  );

  f.mounted.dispose();
});

test("Renderer invalidation clears recovery grant",async()=>{

  const f=fixture();

  const verified=await recovery(f);

  f.mounted.invalidateRenderer();

  const response=await f.invoke(

    "RECOVERY_RESET",

    resetInput(verified)
  );

  assert.equal(response.data.success,false);

  assert.equal(f.calls.length,2);

  f.mounted.dispose();
});

test("Active owner session denies account flow",async()=>{

  const f=fixture();

  f.denySession();

  const response=await f.invoke(

    "RECOVERY_REQUEST",

    {username,email}
  );

  assert.equal(response.code,403);

  assert.equal(f.calls.length,0);

  f.mounted.dispose();
});

test("Invalid OTP response cannot issue recovery grant",async()=>{

  const f=fixture({

    override:async(operation)=>{

      if (operation==="RECOVERY_VERIFY") {

        return {

          code:400,

          data:{

            status:"INVALID_OTP",

            authorizationToken:token
          }
        };
      }
    }
  });

  const response=await recovery(f);

  assert.equal(response.data.success,false);

  assert.equal(

    Object.hasOwn(

      response.data,

      "authorizationToken"
    ),

    false
  );

  f.mounted.dispose();
});

test("New recovery request invalidates old grant",async()=>{

  const f=fixture();

  const verified=await recovery(f);

  await f.invoke(

    "RECOVERY_REQUEST",

    {username,email}
  );

  const response=await f.invoke(

    "RECOVERY_RESET",

    resetInput(verified)
  );

  assert.equal(response.data.success,false);

  assert.equal(f.calls.length,3);

  f.mounted.dispose();
});

test("Pending response invalidated by navigation generation",async()=>{

  let finish;

  const f=fixture({

    override:()=>new Promise(resolve=>{

      finish=()=>resolve({

        code:202,

        data:{

          status:"ACCEPTED",

          challengeId:challenge
        }
      });
    })
  });

  const pending=f.invoke(

    "RECOVERY_REQUEST",

    {username,email}
  );

  f.mounted.invalidateRenderer();

  finish();

  const response=await pending;

  assert.equal(response.code,403);

  assert.equal(

    response.data.status,

    "ACCOUNT_CONTEXT_CHANGED"
  );

  f.mounted.dispose();
});

test("Server HTTP 200 INVALID OTP remains a domain failure",async()=>{

  const f=fixture({

    override:async(operation)=>{

      if (operation==="RECOVERY_VERIFY") {

        return {

          code:200,

          data:{

            status:"INVALID",

            authorizationToken:token,

            internalMessage:"PRIVATE"
          }
        };
      }
    }
  });

  const response=await recovery(f);

  assert.equal(response.code,200);

  assert.deepEqual(response.data,{

    status:"INVALID"
  });

  assert.equal(

    JSON.stringify(response).includes(token),

    false
  );

  f.mounted.dispose();
});

test("Invalid OTP does not authorize password reset",async()=>{

  const f=fixture({

    override:async(operation)=>{

      if (operation==="RECOVERY_VERIFY") {

        return {

          code:200,

          data:{

            status:"INVALID"
          }
        };
      }
    }
  });

  await recovery(f);

  const response=await f.invoke(

    "RECOVERY_RESET",

    {

      username,

      email,

      challengeId:challenge,

      authorizationId:grant,

      authorizationToken:token,

      newPassword:"Synthetic123!",

      confirmPassword:"Synthetic123!"
    }
  );

  assert.equal(response.data.success,false);

  assert.equal(f.calls.length,2);

  f.mounted.dispose();
});

for (const status of [

  "INVALID",

  "INVALID_PASSWORD",

  "PASSWORD_REUSED"

]) {

  test(

    "Existing password reset rejection: "+status,

    async()=>{

      const f=fixture({

        override:async(operation)=>{

          if (operation==="RECOVERY_RESET") {

            return {

              code:200,

              data:{

                status,

                authorizationToken:token,

                internalMessage:"PRIVATE"
              }
            };
          }
        }
      });

      const verified=await recovery(f);

      const input=resetInput(verified);

      const response=await f.invoke(

        "RECOVERY_RESET",

        input
      );

      assert.equal(response.code,200);

      assert.deepEqual(

        response.data,

        {status}
      );

      assert.equal(

        JSON.stringify(response).includes(token),

        false
      );

      const duplicate=await f.invoke(

        "RECOVERY_RESET",

        input
      );

      if (status==="INVALID") {

        assert.equal(duplicate.data.success,false);

        assert.equal(f.calls.length,3);

      } else {

        assert.equal(duplicate.code,200);

        assert.deepEqual(duplicate.data,{status});

        assert.equal(f.calls.length,4);
      }

      f.mounted.dispose();
    }
  );
}

test("Unknown recovery status never becomes success",async()=>{

  const f=fixture({

    override:async(operation)=>{

      if (operation==="RECOVERY_VERIFY") {

        return {

          code:200,

          data:{

            status:"UNKNOWN_STATUS",

            authorizationToken:token
          }
        };
      }
    }
  });

  const response=await recovery(f);

  assert.equal(response.data.success,false);

  assert.equal(

    Object.hasOwn(

      response.data,

      "authorizationToken"
    ),

    false
  );

  f.mounted.dispose();
});