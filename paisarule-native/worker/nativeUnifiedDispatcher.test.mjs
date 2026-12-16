import test from "node:test";
import assert from "node:assert/strict";

import {
  createUnifiedNativeDispatcher,
  listNativeRoutes
} from "./nativeUnifiedDispatcher.mjs";

const BASE = "https://native-api.paisarule.com";
const PREFIX = "/native/v1";

const token = "a".repeat(64);

const owner = {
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
  databaseNow: "2026-01-01T10:00:01.000Z",
  expiresAt: "2026-01-01T11:00:00.000Z"
};

const challengeId =
  "44444444-4444-4444-8444-444444444444";

function json(data, status = 200) {

  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json"
    }
  });
}

function fixture(overrides = {}) {

  const calls = [];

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

      upstreamFetch: async (input, options) => {

        const url = new URL(input);

        assert.equal(
          url.origin,
          "https://api.paisarule.com"
        );

        assert.equal(options.redirect, "manual");

        calls.push(url.pathname);

        switch (url.pathname) {

          case "/owner/auth/login":

            return json({
              ...owner,
              status: "OWNER_LOGGED_IN",
              sessionId: challengeId,
              sessionToken: token
            });

          case "/owner/auth/session":

            return json(owner);

          case "/owner/auth/session/touch":

            return json({
              success: true,
              status: "OWNER_SESSION_RENEWED",
              ownerId: owner.ownerId,
              branchId: owner.branchId,
              databaseNow: owner.databaseNow,
              expiresAt: owner.expiresAt
            });

          case "/owner/auth/session/logout":

            return json({
              success: true,
              status: "OWNER_LOGGED_OUT"
            });

          case "/registration/username-availability":

            return json({
              success: true,
              verified: true,
              username: "testowner",
              available: true
            });

          case "/registration/owner/setup-password":

            return json({
              success: true,
              status: "PASSWORD_SETUP_COMPLETE"
            });

          case "/owner/auth/recovery/request":

            return json({
              status: "ACCEPTED",
              challengeId,
              resendAfterSeconds: 60
            });

          default:

            throw Error("UNEXPECTED_TEST_ROUTE");
        }
      },

      ...overrides
    });

  return { dispatcher, calls };
}

function request(path, method = "GET", data, headers = {}) {

  return new Request(BASE + PREFIX + path, {

    method,

    headers: {
      ...(data !== undefined
        ? { "Content-Type": "application/json" }
        : {}),

      ...headers
    },

    ...(data !== undefined
      ? { body: JSON.stringify(data) }
      : {})

  });
}

test("Exactly fourteen unique routes", () => {

  const routes = listNativeRoutes();

  assert.equal(routes.length, 14);

  assert.equal(
    new Set(routes.map(route => route.path)).size,
    14
  );
});

test("Production activation rejected", () => {

  assert.throws(() =>
    createUnifiedNativeDispatcher({
      enabled: true
    })
  );
});

test("Missing trusted configuration rejected", () => {

  assert.throws(() =>
    createUnifiedNativeDispatcher({
      enabled: true,
      testOnly: true
    })
  );
});

test("Health never claims production readiness", async () => {

  const dispatcher =
    createUnifiedNativeDispatcher();

  const response = await dispatcher.handle(
    request("/health")
  );

  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.configuredRoutes, 14);
  assert.equal(data.productionEnabled, false);
});

test("Every non-health route disabled by default", async () => {

  const dispatcher =
    createUnifiedNativeDispatcher();

  for (const route of listNativeRoutes()) {

    if (route.operation === "HEALTH") continue;

    const response = await dispatcher.handle(
      new Request(BASE + route.path, {
        method: route.method
      })
    );

    assert.equal(response.status, 503);
  }
});

test("Unified login reaches existing signed auth", async () => {

  const { dispatcher, calls } = fixture();

  const response = await dispatcher.handle(
    request("/owner/auth/login", "POST", {
      username: "testowner",
      password: "SyntheticPassword123!"
    })
  );

  assert.equal(response.status, 200);

  const data = await response.json();

  assert.equal(data.status, "OWNER_LOGGED_IN");
  assert.equal(data.businessId, owner.businessId);
  assert.equal(data.sessionToken, token);

  assert.deepEqual(calls, [
    "/owner/auth/login",
    "/owner/auth/session"
  ]);
});

test("Unified session verification", async () => {

  const { dispatcher } = fixture();

  const response = await dispatcher.handle(
    request(
      "/owner/auth/session",
      "GET",
      undefined,
      { Authorization: "Bearer " + token }
    )
  );

  assert.equal(response.status, 200);

  const data = await response.json();

  assert.equal(data.businessId, owner.businessId);
  assert.equal("sessionToken" in data, false);
});

test("Unified username availability", async () => {

  const { dispatcher, calls } = fixture();

  const response = await dispatcher.handle(
    request(
      "/registration/username-availability?username=testowner"
    )
  );

  assert.equal(response.status, 200);

  assert.equal(
    (await response.json()).available,
    true
  );

  assert.deepEqual(calls, [
    "/registration/username-availability"
  ]);
});

test("Unified password setup", async () => {

  const { dispatcher, calls } = fixture();

  const response = await dispatcher.handle(
    request(
      "/registration/owner/setup-password",
      "POST",
      {
        token: "a".repeat(43),
        password: "SyntheticPassword123!",
        confirmPassword: "SyntheticPassword123!"
      }
    )
  );

  assert.equal(response.status, 200);

  assert.equal(
    (await response.json()).status,
    "PASSWORD_SETUP_COMPLETE"
  );

  assert.equal(calls.length, 1);
});

test("Unified recovery request", async () => {

  const { dispatcher, calls } = fixture();

  const response = await dispatcher.handle(
    request(
      "/owner/auth/recovery/request",
      "POST",
      {
        username: "testowner",
        email: "testowner@gmail.com"
      }
    )
  );

  assert.equal(response.status, 200);

  assert.equal(
    (await response.json()).status,
    "ACCEPTED"
  );

  assert.equal(calls.length, 1);
});

test("Untrusted Worker subrequests blocked", async () => {

  const { dispatcher, calls } = fixture();

  const response = await dispatcher.handle(
    request(
      "/owner/auth/login",
      "POST",
      {
        username: "testowner",
        password: "SyntheticPassword123!"
      },
      { "cf-worker": "untrusted" }
    )
  );

  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("Browser cookie blocked", async () => {

  const { dispatcher, calls } = fixture();

  const response = await dispatcher.handle(
    request(
      "/owner/auth/session",
      "GET",
      undefined,
      { Cookie: "test=value" }
    )
  );

  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("Existing Website origin denied", async () => {

  const { dispatcher, calls } = fixture();

  const response = await dispatcher.handle(
    new Request(
      "https://paisarule.com/native/v1/health"
    )
  );

  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("Admin routes not exposed", async () => {

  const { dispatcher, calls } = fixture();

  const response = await dispatcher.handle(
    request("/registration/admin/applications/pending")
  );

  assert.equal(response.status, 404);
  assert.equal(calls.length, 0);
});

test("Local automatic registration not exposed", async () => {

  const { dispatcher, calls } = fixture();

  const response = await dispatcher.handle(
    request("/registration/automatic/submit", "POST", {})
  );

  assert.equal(response.status, 404);
  assert.equal(calls.length, 0);
});

test("Unknown route cannot reach upstream", async () => {

  const { dispatcher, calls } = fixture();

  const response = await dispatcher.handle(
    request("/arbitrary-proxy")
  );

  assert.equal(response.status, 404);
  assert.equal(calls.length, 0);
});

test("Wrong method rejected", async () => {

  const { dispatcher, calls } = fixture();

  const response = await dispatcher.handle(
    request("/owner/auth/login")
  );

  assert.equal(response.status, 405);
  assert.equal(calls.length, 0);
});

test("Unexpected query rejected", async () => {

  const { dispatcher, calls } = fixture();

  const response = await dispatcher.handle(
    request("/owner/auth/session?ownerId=test")
  );

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("Unverified login ingress blocks upstream", async () => {

  const { dispatcher, calls } = fixture({

    resolveTrustedIngress: async () => ({
      verified: false
    })

  });

  const response = await dispatcher.handle(
    request("/owner/auth/login", "POST", {
      username: "testowner",
      password: "SyntheticPassword123!"
    })
  );

  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("Unified health response cannot be cached", async () => {

  const { dispatcher } = fixture();

  const response = await dispatcher.handle(
    request("/health")
  );

  assert.equal(
    response.headers.get("cache-control"),
    "no-store"
  );

  assert.equal(
    response.headers.has("access-control-allow-origin"),
    false
  );
});