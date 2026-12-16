"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createNativeReceptionSession
} = require("./nativeReceptionSession.cjs");

const sender = Object.freeze({ id: 1 });

const metadata = {
  success: true,
  status: "OWNER_SESSION_VALID",
  role: "OWNER",

  ownerId: "11111111-1111-4111-8111-111111111111",
  businessId: "22222222-2222-4222-8222-222222222222",
  branchId: "33333333-3333-4333-8333-333333333333",

  binding: "a".repeat(64),

  username: "testowner",
  ownerName: "Test Owner",
  businessName: "Test Business",
  branchName: "Test Branch",

  loginAt: "2026-01-01T10:00:00.000Z",
  databaseNow: "2026-01-01T10:00:01.000Z",
  expiresAt: "2026-01-01T11:00:00.000Z"
};

function fixture(overrides = {}) {

  const calls = [];

  const bridge = createNativeReceptionSession({

    authorizeSender: event => event === sender,

    ownerClient: {

      async verifySession() {
        calls.push("validate");
        return metadata;
      },

      async touchSession() {
        calls.push("touch");

        return {
          ...metadata,
          status: "OWNER_SESSION_RENEWED"
        };
      },

      async logout() {
        calls.push("logout");

        return {
          success: true,
          status: "OWNER_LOGGED_OUT"
        };
      },

      ...overrides
    }
  });

  return { bridge, calls };
}

test("Validate never invokes renewal", async () => {

  const { bridge, calls } = fixture();

  const result =
    await bridge.handle(sender, "validate");

  assert.equal(result.success, true);
  assert.deepEqual(calls, ["validate"]);
});

test("Explicit touch invokes only renewal", async () => {

  const { bridge, calls } = fixture();

  const result =
    await bridge.handle(sender, "touch");

  assert.equal(
    result.status,
    "OWNER_SESSION_RENEWED"
  );

  assert.deepEqual(calls, ["touch"]);
});

test("Explicit logout invokes only logout", async () => {

  const { bridge, calls } = fixture();

  const result =
    await bridge.handle(sender, "logout");

  assert.equal(
    result.status,
    "OWNER_LOGGED_OUT"
  );

  assert.deepEqual(calls, ["logout"]);
});

test("Unauthorized sender blocked", async () => {

  const { bridge, calls } = fixture();

  assert.equal(
    (await bridge.handle({}, "validate")).status,
    "IPC_DENIED"
  );

  assert.equal(calls.length, 0);
});

test("Lookalike sender blocked", async () => {

  const { bridge } = fixture();

  assert.equal(
    (await bridge.handle({ id: 1 }, "touch")).status,
    "IPC_DENIED"
  );
});

test("Unknown operation blocked", async () => {

  const { bridge, calls } = fixture();

  assert.equal(
    (await bridge.handle(sender, "fetch")).status,
    "INVALID_OPERATION"
  );

  assert.equal(calls.length, 0);
});

test("Caller cannot supply scope or credentials", async () => {

  const { bridge, calls } = fixture();

  const result = await bridge.handle(
    sender,
    "validate",
    { ownerId: metadata.ownerId }
  );

  assert.equal(result.status, "INVALID_OPERATION");
  assert.equal(calls.length, 0);
});

test("Bearer token fields never forwarded", async () => {

  const { bridge } = fixture({

    verifySession: async () => ({
      ...metadata,
      sessionToken: "b".repeat(64),
      authorization: "Bearer " + "b".repeat(64)
    })
  });

  const result =
    await bridge.handle(sender, "validate");

  assert.equal(result.success, true);
  assert.equal("sessionToken" in result, false);
  assert.equal("authorization" in result, false);

  assert.equal(
    JSON.stringify(result).includes("b".repeat(64)),
    false
  );
});

test("Invalid session is not reported as active", async () => {

  const { bridge } = fixture({

    verifySession: async () => ({
      success: false,
      status: "SESSION_INVALID"
    })
  });

  const result =
    await bridge.handle(sender, "validate");

  assert.equal(result.success, false);
  assert.equal(result.status, "SESSION_INVALID");
});

test("Network failure never reports logout success", async () => {

  const { bridge } = fixture({

    logout: async () => ({
      success: false,
      status: "LOGOUT_UNCONFIRMED"
    })
  });

  const result =
    await bridge.handle(sender, "logout");

  assert.equal(result.success, false);
  assert.equal(result.status, "LOGOUT_UNCONFIRMED");
});

test("Malformed binding rejected", async () => {

  const { bridge } = fixture({

    verifySession: async () => ({
      ...metadata,
      binding: "invalid"
    })
  });

  assert.equal(
    (await bridge.handle(sender, "validate")).success,
    false
  );
});

test("Expired metadata rejected", async () => {

  const { bridge } = fixture({

    verifySession: async () => ({
      ...metadata,
      expiresAt: metadata.databaseNow
    })
  });

  assert.equal(
    (await bridge.handle(sender, "validate")).success,
    false
  );
});

test("Concurrent session operations blocked", async () => {

  let release;

  const { bridge } = fixture({

    verifySession: () => new Promise(resolve => {
      release = resolve;
    })
  });

  const first = bridge.handle(sender, "validate");

  const second =
    await bridge.handle(sender, "touch");

  assert.equal(second.status, "REQUEST_IN_PROGRESS");

  release(metadata);

  assert.equal((await first).success, true);
});

test("Internal errors sanitized", async () => {

  const { bridge } = fixture({

    verifySession: async () => {
      throw Error("private-internal-detail");
    }
  });

  const result =
    await bridge.handle(sender, "validate");

  assert.deepEqual(result, {
    success: false,
    status: "SESSION_UNAVAILABLE"
  });
});