import test from "node:test";
import assert from "node:assert/strict";

import {
  createNativeWorkerAuth
} from "./nativeWorkerAuth.mjs";

const credentials = {
  username: "testowner",
  password: "MockPassword123!"
};

const token = "a".repeat(64);

const login = {
  success: true,
  status: "OWNER_LOGGED_IN",
  role: "OWNER",

  ownerId: "11111111-1111-4111-8111-111111111111",
  businessId: "22222222-2222-4222-8222-222222222222",
  branchId: "33333333-3333-4333-8333-333333333333",
  sessionId: "44444444-4444-4444-8444-444444444444",

  username: credentials.username,
  sessionToken: token,
  expiresAt: "2026-01-01T11:00:00.000Z"
};

const verified = {
  success: true,
  status: "OWNER_SESSION_VALID",
  role: "OWNER",

  ownerId: login.ownerId,
  businessId: login.businessId,
  branchId: login.branchId,

  username: login.username,
  ownerName: "Test Owner",
  businessName: "Test Business",
  branchName: "Test Branch",

  loginAt: "2026-01-01T10:00:00.000Z",
  databaseNow: "2026-01-01T10:00:01.000Z",
  expiresAt: login.expiresAt
};

function json(data, status = 200) {

  return new Response(
    JSON.stringify(data),
    {
      status,
      headers: {
        "Content-Type": "application/json"
      }
    }
  );
}

function fixture(options = {}) {

  const calls = [];

  const auth = createNativeWorkerAuth({

    enabled: true,
    secretHex: "ab".repeat(32),

    resolveTrustedIngress: async () => ({
      verified: true,
      clientIp: "192.0.2.10"
    }),

    upstreamFetch: async (url, config) => {

      calls.push({
        url,
        method: config.method
      });

      if (
        url ===
        "https://api.paisarule.com/owner/auth/login"
      ) {

        assert.match(
          config.headers[
            "x-paisarule-owner-auth-signature"
          ],
          /^[a-f0-9]{64}$/
        );

        return json(
          options.loginData || login,
          options.loginStatus || 200
        );
      }

      assert.equal(
        new Headers(config.headers)
          .get("authorization"),
        "Bearer " + token
      );

      if (url.endsWith("/logout")) {

        return json({
          success: true,
          status: "OWNER_LOGGED_OUT"
        });
      }

      if (url.endsWith("/session")) {
        return json(
          options.sessionData || verified
        );
      }

      throw Error("UNEXPECTED_TEST_ENDPOINT");
    },

    ...(options.dependencies || {})
  });

  return { auth, calls };
}

test("Worker authentication disabled by default", async () => {

  const auth = createNativeWorkerAuth();

  assert.equal(
    (await auth.login(credentials)).status,
    "NATIVE_AUTH_DISABLED"
  );
});

test("Trusted server dependencies required", () => {

  assert.throws(() =>
    createNativeWorkerAuth({
      enabled: true
    })
  );
});

test("Unverified ingress prevents login", async () => {

  const { auth, calls } = fixture({
    dependencies: {
      resolveTrustedIngress: async () => ({
        verified: false
      })
    }
  });

  const result = await auth.login(credentials);

  assert.equal(
    result.status,
    "TRUSTED_INGRESS_REQUIRED"
  );

  assert.equal(calls.length, 0);
});

test("Client supplied identity rejected", async () => {

  const { auth, calls } = fixture();

  const result = await auth.login({
    ...credentials,
    ownerId: "untrusted"
  });

  assert.equal(result.success, false);
  assert.equal(calls.length, 0);
});

test("Actual login contract supported", async () => {

  const { auth, calls } = fixture();

  const result = await auth.login(credentials);

  assert.equal(result.success, true);
  assert.equal(result.ownerId, login.ownerId);
  assert.equal(result.businessId, login.businessId);
  assert.equal(result.branchId, login.branchId);

  assert.equal(
    result.databaseNow,
    verified.databaseNow
  );

  assert.equal(calls.length, 2);
});

test("Owner display identity preserved", async () => {

  const { auth } = fixture();

  const result = await auth.login(credentials);

  assert.equal(result.ownerName, verified.ownerName);
  assert.equal(result.businessName, verified.businessName);
  assert.equal(result.branchName, verified.branchName);
});

test("Existing active session preserved", async () => {

  const { auth, calls } = fixture({
    loginStatus: 409,
    loginData: {
      success: false,
      status: "ALREADY_LOGGED_IN"
    }
  });

  assert.equal(
    (await auth.login(credentials)).status,
    "ALREADY_LOGGED_IN"
  );

  assert.equal(calls.length, 1);
});

test("Different owner scope triggers cleanup", async () => {

  const { auth, calls } = fixture({
    sessionData: {
      ...verified,
      ownerId: login.branchId
    }
  });

  const result = await auth.login(credentials);

  assert.equal(result.success, false);
  assert.equal("sessionToken" in result, false);

  assert.equal(
    calls.filter(call =>
      call.url.endsWith("/logout")
    ).length,
    1
  );
});

test("Invalid credentials preserved", async () => {

  const { auth } = fixture({
    loginStatus: 401,
    loginData: {
      success: false,
      status: "INVALID_CREDENTIALS"
    }
  });

  assert.equal(
    (await auth.login(credentials)).status,
    "INVALID_CREDENTIALS"
  );
});

test("Rate limiting preserved", async () => {

  const { auth } = fixture({
    loginStatus: 429,
    loginData: {
      success: false,
      status: "RATE_LIMITED"
    }
  });

  assert.equal(
    (await auth.login(credentials)).status,
    "RATE_LIMITED"
  );
});

test("Unknown login outcome reported safely", async () => {

  const { auth } = fixture({
    dependencies: {
      upstreamFetch: async () => {
        throw Error("private-error");
      }
    }
  });

  const result = await auth.login(credentials);

  assert.equal(
    result.status,
    "LOGIN_OUTCOME_UNCONFIRMED"
  );

  assert.equal("sessionToken" in result, false);
});

test("Invalid session token blocked", async () => {

  const { auth, calls } = fixture();

  const result = await auth.verifySession(
    "invalid-token"
  );

  assert.equal(result.success, false);
  assert.equal(calls.length, 0);
});