"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createNativePrivateSessionVault
} = require("./nativePrivateSessionVault.cjs");

const {
  createNativeOwnerHttpsClient
} = require("./nativeOwnerHttpsClient.cjs");

const token = "a".repeat(64);

const identity = {
  success: true,
  status: "OWNER_SESSION_VALID",
  role: "OWNER",

  ownerId: "11111111-1111-4111-8111-111111111111",
  businessId: "22222222-2222-4222-8222-222222222222",
  branchId: "33333333-3333-4333-8333-333333333333",

  username: "testowner",
  ownerName: "Test Owner",
  businessName: "Test Business",
  branchName: "Test Branch",

  loginAt: "2026-01-01T10:00:00.000Z",
  databaseNow: "2026-01-01T10:00:00.000Z",
  expiresAt: "2026-01-01T11:00:00.000Z"
};

const login = {
  ...identity,
  status: "OWNER_LOGGED_IN",
  sessionId: "44444444-4444-4444-8444-444444444444",
  sessionToken: token
};

const renewal = {
  ...identity,
  status: "OWNER_SESSION_RENEWED",
  databaseNow: "2026-01-01T10:30:00.000Z",
  expiresAt: "2026-01-01T11:30:00.000Z"
};

function fixture() {

  let now = 0;

  const vault =
    createNativePrivateSessionVault({
      monotonicNow: () => now
    });

  vault.establish(login, identity);

  return {
    vault,
    advance: value => {
      now += value;
    }
  };
}

test("Explicit renewal extends verified deadline", () => {

  const { vault, advance } = fixture();

  const before = vault.snapshot();

  advance(1800000);

  assert.equal(
    vault.remainingMs(),
    1800000
  );

  vault.renewFromServer(renewal);

  assert.equal(
    vault.remainingMs(),
    3600000
  );

  assert.equal(
    vault.snapshot().binding,
    before.binding
  );

  assert.equal(
    vault.snapshot().expiresAt,
    renewal.expiresAt
  );
});

test("Ordinary validation does not renew deadline", () => {

  const { vault, advance } = fixture();

  advance(1800000);

  vault.validateServerResponse({
    ...renewal,
    status: "OWNER_SESSION_VALID"
  });

  assert.equal(
    vault.remainingMs(),
    1800000
  );
});

test("Renewal cannot switch business", () => {

  const { vault } = fixture();

  assert.throws(() =>
    vault.renewFromServer({
      ...renewal,
      businessId: identity.branchId
    })
  );
});

test("Renewal cannot switch owner", () => {

  const { vault } = fixture();

  assert.throws(() =>
    vault.renewFromServer({
      ...renewal,
      ownerId: identity.businessId
    })
  );
});

test("Renewal cannot switch branch", () => {

  const { vault } = fixture();

  assert.throws(() =>
    vault.renewFromServer({
      ...renewal,
      branchId: identity.ownerId
    })
  );
});

test("Expired session cannot be revived", () => {

  const { vault, advance } = fixture();

  advance(3600001);

  assert.throws(() =>
    vault.renewFromServer(renewal)
  );
});

test("Renewal beyond 60 minutes rejected", () => {

  const { vault } = fixture();

  assert.throws(() =>
    vault.renewFromServer({
      ...renewal,
      expiresAt: "2026-01-02T11:30:00.000Z"
    })
  );
});

test("Unverified renewal rejected", () => {

  const { vault } = fixture();

  assert.throws(() =>
    vault.renewFromServer({
      ...renewal,
      success: false
    })
  );
});

test("Native client touch uses fixed authenticated POST", async () => {

  let now = 0;
  let touches = 0;

  const client =
    createNativeOwnerHttpsClient({

      enabled: true,
      testOnly: true,

      monotonicNow: () => now,

      fetchImpl: async (url, options) => {

        const parsed = new URL(url);

        assert.equal(
          parsed.origin,
          "https://native-api.paisarule.com"
        );

        let result;

        switch (parsed.pathname) {

          case "/native/v1/owner/auth/login":
            result = login;
            break;

          case "/native/v1/owner/auth/session":

            assert.equal(
              options.headers.Authorization,
              "Bearer " + token
            );

            result = identity;
            break;

          case "/native/v1/owner/auth/session/touch":

            assert.equal(
              options.method,
              "POST"
            );

            assert.equal(
              options.headers.Authorization,
              "Bearer " + token
            );

            assert.equal(options.body, undefined);

            touches++;
            result = renewal;
            break;

          case "/native/v1/owner/auth/session/logout":

            result = {
              success: true,
              status: "OWNER_LOGGED_OUT"
            };
            break;

          default:
            throw Error("UNEXPECTED_ROUTE");
        }

        return new Response(
          JSON.stringify(result),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json"
            }
          }
        );
      }
    });

  const signedIn = await client.login({
    username: "testowner",
    password: "SyntheticPassword123!"
  });

  assert.equal(signedIn.success, true);

  now += 1800000;

  const renewed = await client.touchSession();

  assert.equal(renewed.success, true);

  assert.equal(
    renewed.status,
    "OWNER_SESSION_RENEWED"
  );

  assert.equal(
    renewed.binding,
    signedIn.binding
  );

  assert.equal(
    renewed.expiresAt,
    renewal.expiresAt
  );

  assert.equal("sessionToken" in renewed, false);

  assert.equal(touches, 1);

  const logout = await client.logout();

  assert.equal(logout.success, true);
});

test("Touch without session rejected", async () => {

  const client =
    createNativeOwnerHttpsClient({
      enabled: true,
      testOnly: true,

      fetchImpl: async () => {
        throw Error("NETWORK_MUST_NOT_RUN");
      }
    });

  const result = await client.touchSession();

  assert.equal(result.success, false);
  assert.equal(result.status, "SESSION_REQUIRED");
});

test("Disabled client cannot renew", async () => {

  const client =
    createNativeOwnerHttpsClient();

  const result =
    await client.touchSession();

  assert.equal(result.success, false);
  assert.equal(result.status, "NATIVE_CLIENT_DISABLED");
});