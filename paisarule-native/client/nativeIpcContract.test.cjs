"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  CHANNELS,
  createNativeIpcContract
} = require("./nativeIpcContract.cjs");

const trustedSender = Object.freeze({
  id: "trusted-renderer"
});

const scope = {
  ownerId: "11111111-1111-4111-8111-111111111111",
  businessId: "22222222-2222-4222-8222-222222222222",
  branchId: "33333333-3333-4333-8333-333333333333",
  binding: "b".repeat(64),
  expiresAt: "2026-01-01T11:00:00.000Z"
};

function fixture(options = {}) {

  return createNativeIpcContract({

    vault: {
      snapshot: () => null
    },

    transport: {
      checkDatabaseHealth: async () => ({
        success: true,
        status: "HEALTH_ENDPOINT_REACHABLE",
        httpStatus: 200
      })
    },

    authorizeSender: sender =>
      sender === trustedSender,

    ...options
  });
}

test("Trusted dependencies required", () => {
  assert.throws(() =>
    createNativeIpcContract()
  );
});

test("Unauthorized sender rejected", async () => {
  const ipc = fixture();

  const result = await ipc.handle(
    {},
    CHANNELS.SESSION_STATUS
  );

  assert.equal(
    result.status,
    "IPC_SENDER_DENIED"
  );
});

test("Lookalike sender rejected", async () => {
  const ipc = fixture();

  const result = await ipc.handle(
    { id: "trusted-renderer" },
    CHANNELS.SESSION_STATUS
  );

  assert.equal(
    result.status,
    "IPC_SENDER_DENIED"
  );
});

test("Unknown operation rejected", async () => {
  const ipc = fixture();

  const result = await ipc.handle(
    trustedSender,
    "paisarule:arbitrary-fetch"
  );

  assert.equal(
    result.status,
    "IPC_OPERATION_DENIED"
  );
});

test("Caller supplied URL rejected", async () => {
  const ipc = fixture();

  const result = await ipc.handle(
    trustedSender,
    CHANNELS.CONNECTIVITY,
    "https://example.invalid"
  );

  assert.equal(
    result.status,
    "IPC_INVALID_ARGUMENTS"
  );
});

test("Caller supplied owner scope rejected", async () => {
  const ipc = fixture();

  const result = await ipc.handle(
    trustedSender,
    CHANNELS.SESSION_STATUS,
    { ownerId: "fake-owner" }
  );

  assert.equal(
    result.status,
    "IPC_INVALID_ARGUMENTS"
  );
});

test("Caller supplied token rejected", async () => {
  const ipc = fixture();

  const result = await ipc.handle(
    trustedSender,
    CHANNELS.SESSION_STATUS,
    { sessionToken: "a".repeat(64) }
  );

  assert.equal(
    result.status,
    "IPC_INVALID_ARGUMENTS"
  );
});

test("Missing local session reported", async () => {
  const ipc = fixture();

  const result = await ipc.handle(
    trustedSender,
    CHANNELS.SESSION_STATUS
  );

  assert.equal(
    result.status,
    "NO_LOCAL_SESSION"
  );
});

test("Local session metadata returned", async () => {
  const ipc = fixture({
    vault: {
      snapshot: () => scope
    }
  });

  const result = await ipc.handle(
    trustedSender,
    CHANNELS.SESSION_STATUS
  );

  assert.equal(
    result.status,
    "LOCAL_SESSION_PRESENT"
  );

  assert.equal(
    result.ownerId,
    scope.ownerId
  );
});

test("Unexpected token fields never returned", async () => {
  const ipc = fixture({
    vault: {
      snapshot: () => ({
        ...scope,
        sessionToken: "a".repeat(64),
        password: "private-password"
      })
    }
  });

  const result = await ipc.handle(
    trustedSender,
    CHANNELS.SESSION_STATUS
  );

  assert.equal("sessionToken" in result, false);
  assert.equal("password" in result, false);
});

test("Actual endpoint reachability propagated", async () => {
  const ipc = fixture();

  const result = await ipc.handle(
    trustedSender,
    CHANNELS.CONNECTIVITY
  );

  assert.equal(
    result.status,
    "HEALTH_ENDPOINT_REACHABLE"
  );

  assert.equal(result.httpStatus, 200);
});

test("Unhealthy transport fails closed", async () => {
  const ipc = fixture({
    transport: {
      checkDatabaseHealth: async () => ({
        success: false,
        status: "CONNECTION_TIMEOUT"
      })
    }
  });

  const result = await ipc.handle(
    trustedSender,
    CHANNELS.CONNECTIVITY
  );

  assert.equal(result.success, false);
});

test("Fake LIVE transport status rejected", async () => {
  const ipc = fixture({
    transport: {
      checkDatabaseHealth: async () => ({
        success: true,
        status: "LIVE"
      })
    }
  });

  const result = await ipc.handle(
    trustedSender,
    CHANNELS.CONNECTIVITY
  );

  assert.equal(result.success, false);
});

test("Concurrent health requests deduplicated", async () => {

  let calls = 0;

  const ipc = fixture({
    transport: {
      checkDatabaseHealth: async () => {

        calls++;

        await new Promise(resolve =>
          setTimeout(resolve, 20)
        );

        return {
          success: true,
          status: "HEALTH_ENDPOINT_REACHABLE",
          httpStatus: 200
        };
      }
    }
  });

  await Promise.all([
    ipc.handle(
      trustedSender,
      CHANNELS.CONNECTIVITY
    ),
    ipc.handle(
      trustedSender,
      CHANNELS.CONNECTIVITY
    ),
    ipc.handle(
      trustedSender,
      CHANNELS.CONNECTIVITY
    )
  ]);

  assert.equal(calls, 1);
});

test("Transport error details sanitized", async () => {
  const ipc = fixture({
    transport: {
      checkDatabaseHealth: async () => {
        throw Error("private-server-detail");
      }
    }
  });

  const result = await ipc.handle(
    trustedSender,
    CHANNELS.CONNECTIVITY
  );

  assert.equal(result.success, false);

  assert.equal(
    JSON.stringify(result)
      .includes("private-server-detail"),
    false
  );
});

test("Sender validation exception fails closed", async () => {
  const ipc = fixture({
    authorizeSender: () => {
      throw Error("INVALID_SENDER");
    }
  });

  const result = await ipc.handle(
    trustedSender,
    CHANNELS.SESSION_STATUS
  );

  assert.equal(result.success, false);
});