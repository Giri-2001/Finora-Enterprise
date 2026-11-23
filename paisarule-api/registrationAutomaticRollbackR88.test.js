"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  executeAutomaticRegistrationIntegration
} = require("./registrationAutomaticIntegration");

const ID = "123e4567-e89b-42d3-a456-426614174000";
const BUSINESS = "123e4567-e89b-42d3-a456-426614174001";
const BRANCH = "123e4567-e89b-42d3-a456-426614174002";

function fixture(failure) {
  const queries = [];
  let connections = 0;
  let releases = 0;
  let finalSaveCalls = 0;
  let credentialCalls = 0;
  let lockCalls = 0;

  const client = {
    async query(sql) {
      queries.push(sql);

      if (sql === "COMMIT" && failure === "COMMIT") {
        throw new Error("SIMULATED_COMMIT_FAILURE");
      }

      return { rows: [], rowCount: 0 };
    },

    release() {
      releases++;
    }
  };

  const pool = {
    async connect() {
      connections++;
      return client;
    }
  };

  async function finalSave(args) {
    finalSaveCalls++;

    assert.equal(args.client, client);
    assert.equal(args.externalTransaction, true);

    if (failure === "FINAL_SAVE") {
      return { status: "INVALID_REQUEST" };
    }

    return {
      status: "PENDING",
      registrationIntentId: ID,
      businessId: BUSINESS,
      branchId: BRANCH
    };
  }

  async function insertOwnerCredentials(args) {
    credentialCalls++;

    assert.equal(args.client, client);
    assert.equal(args.registration.registrationIntentId, ID);
    assert.equal(typeof args.passwordHash, "string");
    assert.ok(args.passwordHash.length > 0);

    if (failure === "CREDENTIALS") {
      return { status: "CREDENTIAL_REJECTED" };
    }

    return { status: "CREDENTIAL_INSERTED" };
  }

  async function initializeSubscription(args) {
    lockCalls++;

    assert.equal(args.client, client);

    if (failure === "LOCK") {
      throw new Error("SIMULATED_LOCK_VERIFICATION_FAILURE");
    }

    return { status: "SUBSCRIPTION_ACCESS_LOCKED" };
  }

  return {
    args: {
      pool,
      finalSaveArgs: {
        registrationIntentId: ID
      },
      password: "StrongPassword123!",
      confirmPassword: "StrongPassword123!",
      finalSave,
      insertOwnerCredentials,
      initializeSubscription
    },

    state() {
      return {
        queries: [...queries],
        connections,
        releases,
        finalSaveCalls,
        credentialCalls,
        lockCalls
      };
    }
  };
}

async function assertFailure(failure, expectedCounts) {
  const mock = fixture(failure);

  const result = await executeAutomaticRegistrationIntegration(
    mock.args
  );

  const state = mock.state();

  assert.equal(result.success, false);
  assert.equal(
    result.status,
    "REGISTRATION_FAILED_OR_UNCONFIRMED"
  );

  assert.deepEqual(
    state.queries,
    expectedCounts.commitAttempt
      ? ["BEGIN", "COMMIT", "ROLLBACK"]
      : ["BEGIN", "ROLLBACK"]
  );

  assert.equal(state.connections, 1);
  assert.equal(state.releases, 1);
  assert.equal(
    state.finalSaveCalls,
    expectedCounts.finalSave
  );
  assert.equal(
    state.credentialCalls,
    expectedCounts.credentials
  );
  assert.equal(
    state.lockCalls,
    expectedCounts.lock
  );

  const response = JSON.stringify(result);

  assert.equal(response.includes("passwordHash"), false);
  assert.equal(response.includes("StrongPassword"), false);
  assert.equal(response.includes("SIMULATED_"), false);
}

test("R88-A COMMIT failure triggers ROLLBACK", async () => {
  await assertFailure("COMMIT", {
    commitAttempt: true,
    finalSave: 1,
    credentials: 1,
    lock: 1
  });
});

test("R88-B Final Save failure triggers ROLLBACK", async () => {
  await assertFailure("FINAL_SAVE", {
    commitAttempt: false,
    finalSave: 1,
    credentials: 0,
    lock: 0
  });
});

test("R88-C Credentials failure triggers ROLLBACK", async () => {
  await assertFailure("CREDENTIALS", {
    commitAttempt: false,
    finalSave: 1,
    credentials: 1,
    lock: 0
  });
});

test("R88-D Locked Access failure triggers ROLLBACK", async () => {
  await assertFailure("LOCK", {
    commitAttempt: false,
    finalSave: 1,
    credentials: 1,
    lock: 1
  });
});