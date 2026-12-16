"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");

const {

  createAccountHttps,

  isProductionRecoveryTransport

}=require("./nativeAccountHttps.cjs");

const {

  createNativeAccountFlow

}=require("./nativeAccountFlow.cjs");

function approvedTransport(){

  return createAccountHttps({

    enabled:true,

    production:true,

    recoveryReleaseApproved:true
  });
}

function approvedFlow(transport){

  return createNativeAccountFlow({

    transport,

    production:true,

    recoveryReleaseApproved:true,

    recoveryGrantLifetimeMs:300000
  });
}

test("Production HTTPS remains locked by default",()=>{

  assert.throws(

    ()=>createAccountHttps({

      production:true,

      enabled:true
    }),

    /ACCOUNT_GATEWAY_RELEASE_PENDING/
  );
});

test("Production approval must be boolean true",()=>{

  assert.throws(

    ()=>createAccountHttps({

      production:true,

      enabled:true,

      recoveryReleaseApproved:"1"
    }),

    /ACCOUNT_GATEWAY_RELEASE_PENDING/
  );
});

test("Explicitly approved Recovery transport can be constructed",()=>{

  assert.equal(

    isProductionRecoveryTransport(
      approvedTransport()
    ),

    true
  );
});

test("Production transport cannot accept mock fetch override",()=>{

  assert.throws(

    ()=>createAccountHttps({

      production:true,

      enabled:true,

      recoveryReleaseApproved:true,

      fetchImpl:async()=>{

        throw Error("NETWORK_NOT_EXPECTED");
      }
    }),

    /PRODUCTION_TRANSPORT_OVERRIDE_DENIED/
  );
});

test("Disabled transport cannot authorize production Flow",()=>{

  const transport=createAccountHttps({

    production:true,

    enabled:false,

    recoveryReleaseApproved:true
  });

  assert.equal(

    isProductionRecoveryTransport(transport),

    false
  );

  assert.throws(

    ()=>approvedFlow(transport),

    /ACCOUNT_FLOW_RELEASE_PENDING/
  );
});

test("Production Flow requires independent approval",()=>{

  assert.throws(

    ()=>createNativeAccountFlow({

      transport:approvedTransport(),

      production:true,

      recoveryGrantLifetimeMs:300000
    }),

    /ACCOUNT_FLOW_RELEASE_PENDING/
  );
});

test("Synthetic transport cannot authorize production Flow",()=>{

  assert.throws(

    ()=>approvedFlow({

      execute:async()=>{

        throw Error("NETWORK_NOT_EXPECTED");
      }
    }),

    /ACCOUNT_FLOW_RELEASE_PENDING/
  );
});

test("Copied transport object loses private authority",()=>{

  const transport=approvedTransport();

  assert.equal(

    isProductionRecoveryTransport({
      ...transport
    }),

    false
  );
});

test("Production and test modes are mutually exclusive",()=>{

  assert.throws(

    ()=>createNativeAccountFlow({

      transport:approvedTransport(),

      production:true,

      testOnly:true,

      recoveryReleaseApproved:true,

      recoveryGrantLifetimeMs:300000
    }),

    /CONFLICTING_ACCOUNT_MODES/
  );
});

test("Approved production Recovery Flow can be constructed",()=>{

  const flow=approvedFlow(
    approvedTransport()
  );

  assert.equal(
    typeof flow.execute,"function"
  );

  assert.equal(
    typeof flow.clear,"function"
  );

  flow.clear();
});

for(const operation of [

  "REGISTRATION_USERNAME",

  "REGISTRATION_INTENT",

  "REGISTRATION_SEND",

  "REGISTRATION_VERIFY",

  "REGISTRATION_SUBMIT",

  "REGISTRATION_AUTOMATIC_SUBMIT"

]){

  test(

    "Production HTTPS denies "+operation,

    async()=>{

      const response=await approvedTransport()
        .execute(operation,{});

      assert.equal(response.code,503);

      assert.equal(

        response.data.status,

        "REGISTRATION_RELEASE_PENDING"
      );
    }
  );

  test(

    "Production Flow denies "+operation,

    async()=>{

      const flow=approvedFlow(
        approvedTransport()
      );

      const response=await flow.execute(
        operation,{}
      );

      assert.equal(response.code,503);

      assert.equal(

        response.data.status,

        "REGISTRATION_RELEASE_PENDING"
      );
    }
  );
}

test("Invalid Recovery payload cannot reach network",async()=>{

  const response=await approvedTransport()
    .execute("RECOVERY_REQUEST",{});

  assert.equal(response.code,400);

  assert.equal(

    response.data.status,

    "INVALID_ACCOUNT_REQUEST"
  );
});

test("Production OTP verification requires existing challenge",async()=>{

  const flow=approvedFlow(
    approvedTransport()
  );

  const response=await flow.execute(

    "RECOVERY_VERIFY",{});

  assert.equal(response.code,403);

  assert.equal(

    response.data.status,

    "RECOVERY_CONTEXT_REQUIRED"
  );
});

test("Unknown production operation cannot reach network",async()=>{

  const response=await approvedTransport()
    .execute("UNRECOGNIZED_OPERATION",{});

  assert.equal(response.code,503);
});