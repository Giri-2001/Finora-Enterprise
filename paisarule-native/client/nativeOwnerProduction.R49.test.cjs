"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createNativeOwnerHttpsClient
} = require("./nativeOwnerHttpsClient.cjs");

test("Production client exposes only fixed operations", () => {

  const client =
    createNativeOwnerHttpsClient({
      enabled: true,
      production: true
    });

  assert.deepEqual(
    Object.keys(client).sort(),
    [
      "login",
      "logout",
      "touchSession",
      "verifySession"
    ]
  );
});

test("Production mode disabled by default", async () => {

  const client =
    createNativeOwnerHttpsClient({
      production: true
    });

  const result = await client.login({
    username: "owner",
    password: "ExamplePassword123!"
  });

  assert.equal(result.success, false);

  assert.equal(
    result.status,
    "NATIVE_CLIENT_DISABLED"
  );
});

test("Production mock transport injection denied", () => {

  assert.throws(
    () => createNativeOwnerHttpsClient({
      enabled: true,
      production: true,
      fetchImpl: async () => {
        throw Error("MUST_NOT_EXECUTE");
      }
    }),
    /PRODUCTION_TRANSPORT_OVERRIDE_DENIED/
  );
});

test("Production and test modes cannot coexist", () => {

  assert.throws(
    () => createNativeOwnerHttpsClient({
      enabled: true,
      production: true,
      testOnly: true
    }),
    /CONFLICTING_CLIENT_MODES/
  );
});

test("Implicit enabled mode remains forbidden", () => {

  assert.throws(
    () => createNativeOwnerHttpsClient({
      enabled: true
    }),
    /LOCAL_TEST_MODE_REQUIRED/
  );
});

test("Non-boolean production mode denied", () => {

  assert.throws(
    () => createNativeOwnerHttpsClient({
      enabled: true,
      production: "true"
    }),
    /INVALID_CLIENT_MODE/
  );
});

test("Production session verification requires login", async () => {

  const client =
    createNativeOwnerHttpsClient({
      enabled: true,
      production: true
    });

  const result = await client.verifySession();

  assert.equal(result.success, false);
  assert.equal(result.status, "SESSION_REQUIRED");
});

test("Production renewal requires login", async () => {

  const client =
    createNativeOwnerHttpsClient({
      enabled: true,
      production: true
    });

  const result = await client.touchSession();

  assert.equal(result.success, false);
  assert.equal(result.status, "SESSION_REQUIRED");
});