"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {

  randomUUID,

  randomBytes

} = require("node:crypto");

const {

  createNativeAccountVault

} = require("./nativeAccountVault.cjs");

function fixture() {

  let clock = 1000;

  const vault = createNativeAccountVault({

    now:()=>clock
  });

  const input = {

    group:"RECOVERY",

    identity:"synthetic01|synthetic@gmail.com",

    generation:1,

    flowId:randomUUID(),

    token:randomBytes(32).toString("hex"),

    lifetimeMs:60000
  };

  const result = vault.store(input);

  const reference = {

    group:input.group,

    identity:input.identity,

    generation:input.generation,

    flowId:input.flowId,

    handle:result.handle
  };

  return {

    vault,

    input,

    result,

    reference,

    advance(ms) {

      clock += ms;
    }
  };
}

test("Private token never appears in public reference",()=>{

  const f = fixture();

  assert.notEqual(

    f.result.handle,

    f.input.token
  );

  assert.equal(

    JSON.stringify(f.result)
      .includes(f.input.token),

    false
  );
});

test("Exact flow resolves private token",()=>{

  const f = fixture();

  assert.equal(

    f.vault.resolve(f.reference),

    f.input.token
  );
});

test("Recovery and registration isolated",()=>{

  const f = fixture();

  assert.throws(()=>f.vault.resolve({

    ...f.reference,

    group:"REGISTRATION"

  }),/ACCOUNT_FLOW_MISMATCH/);
});

test("Different identity denied",()=>{

  const f = fixture();

  assert.throws(()=>f.vault.resolve({

    ...f.reference,

    identity:"different"

  }),/ACCOUNT_FLOW_MISMATCH/);
});

test("Different generation denied",()=>{

  const f = fixture();

  assert.throws(()=>f.vault.resolve({

    ...f.reference,

    generation:2

  }),/ACCOUNT_FLOW_MISMATCH/);
});

test("Different flow identifier denied",()=>{

  const f = fixture();

  assert.throws(()=>f.vault.resolve({

    ...f.reference,

    flowId:randomUUID()

  }),/ACCOUNT_FLOW_MISMATCH/);
});

test("Forged reference denied",()=>{

  const f = fixture();

  assert.throws(()=>f.vault.resolve({

    ...f.reference,

    handle:randomBytes(32).toString("hex")

  }),/ACCOUNT_FLOW_MISMATCH/);
});

test("Upstream token cannot serve as public reference",()=>{

  const f = fixture();

  assert.throws(()=>f.vault.resolve({

    ...f.reference,

    handle:f.input.token

  }),/ACCOUNT_FLOW_MISMATCH/);
});

test("Expired credential rejected",()=>{

  const f = fixture();

  f.advance(60000);

  assert.throws(

    ()=>f.vault.resolve(f.reference),

    /ACCOUNT_FLOW_EXPIRED/
  );

  assert.equal(f.vault.active(),false);
});

test("Backward clock invalidates credential",()=>{

  const f = fixture();

  f.advance(-1);

  assert.throws(

    ()=>f.vault.resolve(f.reference),

    /ACCOUNT_FLOW_EXPIRED/
  );
});

test("Credential consumed once",()=>{

  const f = fixture();

  assert.equal(

    f.vault.consume(f.reference),

    f.input.token
  );

  assert.throws(

    ()=>f.vault.consume(f.reference),

    /ACCOUNT_FLOW_REQUIRED/
  );
});

test("Replacement invalidates previous reference",()=>{

  const f = fixture();

  const replacement = f.vault.store({

    ...f.input,

    token:randomBytes(32).toString("hex")
  });

  assert.notEqual(

    replacement.handle,

    f.reference.handle
  );

  assert.throws(

    ()=>f.vault.resolve(f.reference),

    /ACCOUNT_FLOW_MISMATCH/
  );
});

test("Clearing vault invalidates current reference",()=>{

  const f = fixture();

  f.vault.clear();

  assert.equal(f.vault.active(),false);

  assert.throws(

    ()=>f.vault.resolve(f.reference),

    /ACCOUNT_FLOW_REQUIRED/
  );
});

test("Disposed vault cannot store new credentials",()=>{

  const f = fixture();

  f.vault.dispose();

  assert.throws(

    ()=>f.vault.store(f.input),

    /ACCOUNT_VAULT_DISPOSED/
  );
});

test("Invalid upstream token rejected",()=>{

  const f = fixture();

  assert.throws(()=>f.vault.store({

    ...f.input,

    token:"invalid"

  }),/ACCOUNT_TOKEN_INVALID/);
});

test("Excess credential lifetime rejected",()=>{

  const f = fixture();

  assert.throws(()=>f.vault.store({

    ...f.input,

    lifetimeMs:300001

  }),/ACCOUNT_LIFETIME_INVALID/);
});

test("Invalid flow identifier rejected",()=>{

  const f = fixture();

  assert.throws(()=>f.vault.store({

    ...f.input,

    flowId:"invalid"

  }),/ACCOUNT_ID_INVALID/);
});

test("Registration credential remains private",()=>{

  const f = fixture();

  const result = f.vault.store({

    ...f.input,

    group:"REGISTRATION"
  });

  assert.equal(

    result.group,

    "REGISTRATION"
  );

  assert.equal(

    JSON.stringify(result)
      .includes(f.input.token),

    false
  );
});

test("Password is not persisted by vault",()=>{

  const f = fixture();

  const result = f.vault.store({

    ...f.input,

    password:"synthetic-password"
  });

  assert.equal(

    Object.hasOwn(result,"password"),

    false
  );

  assert.equal(

    Object.hasOwn(f.vault,"password"),

    false
  );
});

test("Fresh vault contains no session credential",()=>{

  const vault = createNativeAccountVault();

  assert.equal(vault.active(),false);

  assert.throws(

    ()=>vault.resolve({}),

    /ACCOUNT_FLOW_REQUIRED/
  );
});