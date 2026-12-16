import test from "node:test";
import assert from "node:assert/strict";

import {
  createNativeGatewayCandidate
} from "./nativeGatewayCandidate.mjs";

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
  username: "testowner",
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
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json"
    }
  });
}

function fixture({
  loginData = login,
  loginStatus = 200,
  sessionData = verified,
  logoutStatus = 200
} = {}) {

  const calls = [];

  const gateway = createNativeGatewayCandidate({
    enabled: true,
    testOnly: true,

    upstreamFetch: async (url, options) => {

      calls.push({
        url,
        method: options.method
      });

      if (url.endsWith("/auth/login")) {

        assert.equal(
          url,
          "https://api.paisarule.com/owner/auth/login"
        );

        assert.match(
          options.headers[
            "x-paisarule-owner-auth-signature"
          ],
          /^[a-f0-9]{64}$/
        );

        return json(loginData, loginStatus);
      }

      assert.equal(
        new Headers(options.headers)
          .get("authorization"),
        "Bearer " + token
      );

      if (url.endsWith("/session/logout")) {

        return json({
          success: logoutStatus === 200,
          status: logoutStatus === 200
            ? "OWNER_LOGGED_OUT"
            : "SESSION_SERVICE_UNAVAILABLE"
        }, logoutStatus);
      }

      if (url.endsWith("/session")) {
        return json(sessionData);
      }

      throw Error("UNEXPECTED_TEST_ROUTE");
    }
  });

  return { gateway, calls };
}

test("Candidate disabled by default", async () => {

  const gateway = createNativeGatewayCandidate();

  assert.equal(
    (await gateway.login(credentials)).status,
    "NATIVE_AUTH_DISABLED"
  );
});

test("Production activation blocked", () => {

  assert.throws(() =>
    createNativeGatewayCandidate({
      enabled: true
    })
  );
});

test("Actual response without login databaseNow accepted", async () => {

  const { gateway, calls } = fixture();

  const result = await gateway.login(credentials);

  assert.equal(result.success, true);
  assert.equal(result.databaseNow, verified.databaseNow);
  assert.equal(calls.length, 2);
});

test("Owner business and branch identity preserved", async () => {

  const { gateway } = fixture();

  const result = await gateway.login(credentials);

  assert.equal(result.ownerId, login.ownerId);
  assert.equal(result.businessId, login.businessId);
  assert.equal(result.branchId, login.branchId);

  assert.equal(result.ownerName, verified.ownerName);
  assert.equal(result.businessName, verified.businessName);
  assert.equal(result.branchName, verified.branchName);
});

test("Existing active session never automatically revoked", async () => {

  const { gateway, calls } = fixture({
    loginStatus: 409,
    loginData: {
      success: false,
      status: "ALREADY_LOGGED_IN"
    }
  });

  assert.equal(
    (await gateway.login(credentials)).status,
    "ALREADY_LOGGED_IN"
  );

  assert.equal(calls.length, 1);
});

test("Invalid credentials preserved", async () => {

  const { gateway } = fixture({
    loginStatus: 401,
    loginData: {
      success: false,
      status: "INVALID_CREDENTIALS"
    }
  });

  assert.equal(
    (await gateway.login(credentials)).status,
    "INVALID_CREDENTIALS"
  );
});

test("Rate limit preserved", async () => {

  const { gateway } = fixture({
    loginStatus: 429,
    loginData: {
      success: false,
      status: "RATE_LIMITED"
    }
  });

  assert.equal(
    (await gateway.login(credentials)).status,
    "RATE_LIMITED"
  );
});

test("Wrong scope triggers issued-token cleanup", async () => {

  const { gateway, calls } = fixture({
    sessionData: {
      ...verified,
      businessId: login.branchId
    }
  });

  const result = await gateway.login(credentials);

  assert.equal(result.success, false);
  assert.equal("sessionToken" in result, false);

  assert.ok(
    calls.some(call =>
      call.url.endsWith("/session/logout")
    )
  );
});

test("Different username rejected", async () => {

  const { gateway } = fixture({
    sessionData: {
      ...verified,
      username: "anotherowner"
    }
  });

  assert.equal(
    (await gateway.login(credentials)).success,
    false
  );
});

test("Missing display identity rejected", async () => {

  const { gateway } = fixture({
    sessionData: {
      ...verified,
      businessName: ""
    }
  });

  assert.equal(
    (await gateway.login(credentials)).success,
    false
  );
});

test("Cleanup failure explicitly reported", async () => {

  const { gateway } = fixture({
    sessionData: {
      ...verified,
      ownerId: login.branchId
    },
    logoutStatus: 503
  });

  assert.equal(
    (await gateway.login(credentials)).status,
    "SESSION_CLEANUP_REQUIRED"
  );
});

test("Non-synthetic credentials blocked before upstream", async () => {

  const { gateway, calls } = fixture();

  const result = await gateway.login({
    username: "anotherowner",
    password: "AnotherPassword123!"
  });

  assert.equal(result.success, false);
  assert.equal(calls.length, 0);
});

test("Explicit logout uses exact session token", async () => {

  const { gateway, calls } = fixture();

  assert.equal(
    await gateway.logout(token),
    true
  );

  assert.equal(calls.length, 1);

  assert.ok(
    calls[0].url.endsWith("/session/logout")
  );
});