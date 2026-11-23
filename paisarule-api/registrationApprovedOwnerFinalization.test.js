"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createApprovedOwnerFinalization
} = require("./registrationApprovedOwnerFinalization");

const ID = "11111111-1111-4111-8111-111111111111";

function fixture({
  status = "APPROVED",
  activation = "CREATED",
  invitation = "CREATED",
  welcome = "QUEUED",
  failIsolation = false
} = {}) {
  const calls = [];
  let released = false;

  const client = {
    query: async (sql) => {
      calls.push(sql);
      if (sql.includes("FOR UPDATE")) {
        return {
          rows: [{
            registration_intent_id: ID,
            approval_status: status
          }]
        };
      }
      return { rows: [] };
    },
    release: () => { released = true; }
  };

  const service = createApprovedOwnerFinalization({
    pool: { connect: async () => client },
    assertIsolatedClient: async () => {
      calls.push("ISOLATION_CHECK");
      if (failIsolation) throw new Error("ISOLATION_DENIED");
    },
    activateApprovedOwner: async () => {
      calls.push("ACTIVATE");
      return { status: activation };
    },
    createSetupInvitation: async () => {
      calls.push("INVITE");
      return { status: invitation, token: "NOT_FOR_RESPONSE" };
    },
    queueWelcome: async () => {
      calls.push("QUEUE");
      return { status: welcome };
    }
  });

  return {
    service,
    calls,
    get released() { return released; }
  };
}

test("D452-01 requires database pool", () => {
  assert.throws(
    () => createApprovedOwnerFinalization(),
    /DATABASE_POOL_REQUIRED/
  );
});

test("D452-02 requires all trusted adapters", () => {
  assert.throws(
    () => createApprovedOwnerFinalization({
      pool: { connect: async () => ({}) }
    }),
    /TRUSTED_ADAPTER_REQUIRED/
  );
});

test("D452-03 finalizes only approved Owner", async () => {
  const f = fixture();
  const result = await f.service.finalize({
    registrationIntentId: ID
  });

  assert.deepEqual(result, {
    status: "FINALIZED",
    welcome: "QUEUED"
  });
  assert.deepEqual(
    f.calls.filter(x =>
      ["ISOLATION_CHECK", "ACTIVATE", "INVITE", "QUEUE"].includes(x)
    ),
    ["ISOLATION_CHECK", "ACTIVATE", "INVITE", "QUEUE"]
  );
  assert.equal(f.calls.at(-1), "COMMIT");
  assert.equal(f.released, true);
});

test("D452-04 rejects pending application", async () => {
  const f = fixture({ status: "PENDING" });
  const result = await f.service.finalize({
    registrationIntentId: ID
  });

  assert.equal(result.status, "NOT_APPROVED");
  assert.equal(f.calls.includes("ACTIVATE"), false);
  assert.equal(f.calls.includes("ROLLBACK"), true);
});

test("D452-05 rejects rejected application", async () => {
  const f = fixture({ status: "REJECTED" });
  const result = await f.service.finalize({
    registrationIntentId: ID
  });

  assert.equal(result.status, "NOT_APPROVED");
  assert.equal(f.calls.includes("ACTIVATE"), false);
});

test("D452-06 idempotent adapter stops duplicate invitation", async () => {
  const f = fixture({ activation: "ALREADY_FINALIZED" });
  const result = await f.service.finalize({
    registrationIntentId: ID
  });

  assert.equal(result.status, "ALREADY_FINALIZED");
  assert.equal(f.calls.includes("INVITE"), false);
  assert.equal(f.calls.includes("QUEUE"), false);
});

test("D452-07 invitation failure rolls back everything", async () => {
  const f = fixture({ invitation: "FAILED" });

  await assert.rejects(
    f.service.finalize({ registrationIntentId: ID }),
    /SETUP_INVITATION_FAILED/
  );

  assert.equal(f.calls.includes("ROLLBACK"), true);
  assert.equal(f.calls.includes("COMMIT"), false);
  assert.equal(f.released, true);
});

test("D452-08 outbox failure rolls back activation", async () => {
  const f = fixture({ welcome: "FAILED" });

  await assert.rejects(
    f.service.finalize({ registrationIntentId: ID }),
    /WELCOME_OUTBOX_FAILED/
  );

  assert.equal(f.calls.includes("ROLLBACK"), true);
  assert.equal(f.calls.includes("COMMIT"), false);
});

test("D452-09 isolation failure prevents all reads and writes", async () => {
  const f = fixture({ failIsolation: true });

  await assert.rejects(
    f.service.finalize({ registrationIntentId: ID }),
    /ISOLATION_DENIED/
  );

  assert.equal(f.calls.some(x => x.includes("FOR UPDATE")), false);
  assert.equal(f.calls.includes("ACTIVATE"), false);
  assert.equal(f.calls.includes("ROLLBACK"), true);
});

test("D452-10 invalid ID never checks out a client", async () => {
  const f = fixture();

  await assert.rejects(
    f.service.finalize({ registrationIntentId: "invalid" }),
    /INVALID_REGISTRATION_INTENT_ID/
  );

  assert.equal(f.calls.length, 0);
});