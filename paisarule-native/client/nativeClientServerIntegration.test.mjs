import test from "node:test";
import assert from "node:assert/strict";

import clientModule from "./nativeOwnerHttpsClient.cjs";

import {
  createUnifiedNativeDispatcher
} from "../worker/nativeUnifiedDispatcher.mjs";

const {
  createNativeOwnerHttpsClient
} = clientModule;

const credentials = {
  username: "testowner",
  password: "SyntheticPassword123!"
};

const token = "a".repeat(64);

const owner = {
  success: true,
  status: "OWNER_SESSION_VALID",
  role: "OWNER",

  ownerId: "11111111-1111-4111-8111-111111111111",
  businessId: "22222222-2222-4222-8222-222222222222",
  branchId: "33333333-3333-4333-8333-333333333333",

  username: credentials.username,
  ownerName: "Test Owner",
  businessName: "Test Business",
  branchName: "Test Branch",

  loginAt: "2026-01-01T10:00:00.000Z",
  databaseNow: "2026-01-01T10:00:01.000Z",
  expiresAt: "2026-01-01T11:00:00.000Z"
};

const sessionId =
  "44444444-4444-4444-8444-444444444444";

function json(data, status = 200) {

  return new Response(
    JSON.stringify(data),
    {
      status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store"
      }
    }
  );
}

function fixture(options = {}) {

  let active = options.active === true;
  let revoked = false;
  let wrongScope = false;
  let offline = false;

  const calls = [];

  // No real network transport is supplied.
  // Every request terminates inside this fixture.

  const dispatcher =
    createUnifiedNativeDispatcher({

      enabled: true,
      testOnly: true,

      ownerAuthSecretHex: "ab".repeat(32),
      registrationSecretHex: "cd".repeat(32),

      resolveTrustedIngress: async () => ({
        verified: true,
        clientIp: "192.0.2.10"
      }),

      upstreamFetch: async (input, config) => {

        const url = new URL(input);

        assert.equal(
          url.origin,
          "https://api.paisarule.com"
        );

        const headers =
          new Headers(config.headers);

        calls.push(url.pathname);

        if (offline) {
          throw Error("SYNTHETIC_OFFLINE");
        }

        if (
          url.pathname ===
          "/owner/auth/login"
        ) {

          assert.equal(config.method, "POST");

          assert.match(
            headers.get(
              "x-paisarule-owner-auth-signature"
            ),
            /^[a-f0-9]{64}$/
          );

          assert.deepEqual(
            JSON.parse(
              new TextDecoder().decode(config.body)
            ),
            credentials
          );

          if (active) {

            return json({
              success: false,
              status: "ALREADY_LOGGED_IN"
            }, 409);
          }

          if (options.invalidCredentials) {

            return json({
              success: false,
              status: "INVALID_CREDENTIALS"
            }, 401);
          }

          active = true;
          revoked = false;

          // Match raw Railway Login response.
          // databaseNow comes from session verification.

          return json({
            success: true,
            status: "OWNER_LOGGED_IN",
            role: "OWNER",

            ownerId: owner.ownerId,
            businessId: owner.businessId,
            branchId: owner.branchId,

            username: owner.username,

            sessionId,
            sessionToken: token,
            expiresAt: owner.expiresAt
          });
        }

        assert.equal(
          headers.get("authorization"),
          "Bearer " + token
        );

        if (
          url.pathname ===
          "/owner/auth/session"
        ) {

          if (!active) {

            return json({
              success: false,
              status: "SESSION_INVALID"
            }, 401);
          }

          return json(
            wrongScope
              ? {
                  ...owner,
                  businessId: owner.branchId
                }
              : owner
          );
        }

        if (
          url.pathname ===
          "/owner/auth/session/logout"
        ) {

          if (options.logoutFailure) {

            return json({
              success: false,
              status: "UNAVAILABLE"
            }, 503);
          }

          active = false;
          revoked = true;

          return json({
            success: true,
            status: "OWNER_LOGGED_OUT"
          });
        }

        throw Error("UNEXPECTED_UPSTREAM");
      }
    });

  function makeClient() {

    return createNativeOwnerHttpsClient({

      enabled: true,
      testOnly: true,
      monotonicNow: () => 1000,

      fetchImpl: async (url, config) => {

        assert.equal(
          new URL(url).origin,
          "https://native-api.paisarule.com"
        );

        return dispatcher.handle(
          new Request(url, config)
        );
      }
    });
  }

  return {
    client: makeClient(),
    makeClient,
    calls,
    isActive: () => active,
    wasRevoked: () => revoked,

    changeScope: () => {
      wrongScope = true;
    },

    disconnect: () => {
      offline = true;
    }
  };
}

test("Full native client to server login", async () => {

  const f = fixture();

  const result =
    await f.client.login(credentials);

  assert.equal(result.success, true);
  assert.equal(result.role, "OWNER");

  assert.equal(result.ownerId, owner.ownerId);
  assert.equal(result.businessId, owner.businessId);
  assert.equal(result.branchId, owner.branchId);

  assert.equal(result.businessName, owner.businessName);
  assert.equal(result.branchName, owner.branchName);

  assert.equal("sessionToken" in result, false);
  assert.equal(f.isActive(), true);

  assert.deepEqual(f.calls, [
    "/owner/auth/login",
    "/owner/auth/session",
    "/owner/auth/session"
  ]);
});

test("Complete login verify logout lifecycle", async () => {

  const f = fixture();

  assert.equal(
    (await f.client.login(credentials)).success,
    true
  );

  assert.equal(
    (await f.client.verifySession()).success,
    true
  );

  assert.equal(
    (await f.client.logout()).status,
    "OWNER_LOGGED_OUT"
  );

  assert.equal(f.isActive(), false);
  assert.equal(f.wasRevoked(), true);

  assert.equal(
    (await f.client.verifySession()).status,
    "SESSION_REQUIRED"
  );
});

test("Second client cannot revoke active owner", async () => {

  const f = fixture();

  const second = f.makeClient();

  assert.equal(
    (await f.client.login(credentials)).success,
    true
  );

  assert.equal(
    (await second.login(credentials)).status,
    "ALREADY_LOGGED_IN"
  );

  assert.equal(f.isActive(), true);
  assert.equal(f.wasRevoked(), false);

  assert.equal(
    (await f.client.verifySession()).success,
    true
  );
});

test("Second client permitted after explicit logout", async () => {

  const f = fixture();

  const second = f.makeClient();

  assert.equal(
    (await f.client.login(credentials)).success,
    true
  );

  assert.equal(
    (await f.client.logout()).success,
    true
  );

  assert.equal(
    (await second.login(credentials)).success,
    true
  );

  assert.equal(f.isActive(), true);
});

test("Pre-existing server session preserved", async () => {

  const f = fixture({ active: true });

  assert.equal(
    (await f.client.login(credentials)).status,
    "ALREADY_LOGGED_IN"
  );

  assert.equal(f.wasRevoked(), false);
  assert.equal(f.isActive(), true);
});

test("Invalid credentials preserved end to end", async () => {

  const f = fixture({
    invalidCredentials: true
  });

  assert.equal(
    (await f.client.login(credentials)).status,
    "INVALID_CREDENTIALS"
  );

  assert.equal(f.isActive(), false);
});

test("Changed business scope invalidates client access", async () => {

  const f = fixture();

  assert.equal(
    (await f.client.login(credentials)).success,
    true
  );

  f.changeScope();

  assert.equal(
    (await f.client.verifySession()).status,
    "SESSION_SCOPE_MISMATCH"
  );

  assert.equal(
    (await f.client.verifySession()).status,
    "SESSION_REQUIRED"
  );

  assert.equal(f.wasRevoked(), false);
});

test("Network failure cannot report verified access", async () => {

  const f = fixture();

  assert.equal(
    (await f.client.login(credentials)).success,
    true
  );

  f.disconnect();

  const result =
    await f.client.verifySession();

  assert.equal(result.success, false);
  assert.equal(result.status, "SESSION_UNAVAILABLE");
});

test("Failed logout retains session protection", async () => {

  const f = fixture({
    logoutFailure: true
  });

  assert.equal(
    (await f.client.login(credentials)).success,
    true
  );

  assert.equal(
    (await f.client.logout()).status,
    "LOGOUT_UNCONFIRMED"
  );

  assert.equal(
    (await f.client.login(credentials)).status,
    "SESSION_ALREADY_PRESENT"
  );

  assert.equal(f.isActive(), true);
});

test("Unconfirmed login does not create fake session", async () => {

  const f = fixture();

  f.disconnect();

  const result =
    await f.client.login(credentials);

  assert.equal(result.success, false);

  assert.equal(
    (await f.client.verifySession()).status,
    "SESSION_REQUIRED"
  );

  assert.equal(f.isActive(), false);
});