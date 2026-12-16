import test from "node:test";
import assert from "node:assert/strict";

import {
  createNativeSessionLifecycle
} from "./nativeSessionLifecycle.mjs";

import {
  createNativeLoginDelivery
} from "./nativeLoginDelivery.mjs";

const token = "a".repeat(64);

const verified = {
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
  databaseNow: "2026-01-01T10:05:00.000Z",
  expiresAt: "2026-01-01T11:05:00.000Z"
};

const renewed = {
  success: true,
  status: "OWNER_SESSION_RENEWED",
  ownerId: verified.ownerId,
  branchId: verified.branchId,
  databaseNow: verified.databaseNow,
  expiresAt: verified.expiresAt
};

const login = {
  success: true,
  status: "OWNER_LOGGED_IN",
  role: "OWNER",
  ownerId: verified.ownerId,
  businessId: verified.businessId,
  branchId: verified.branchId,
  username: verified.username,
  sessionId: "44444444-4444-4444-8444-444444444444",
  sessionToken: token,
  expiresAt: verified.expiresAt
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json"
    }
  });
}

function fixture(fetcher) {
  return createNativeSessionLifecycle({
    enabled: true,
    testOnly: true,
    upstreamFetch: fetcher
  });
}

test("Lifecycle disabled by default", async () => {
  const api = createNativeSessionLifecycle();

  assert.equal(
    (await api.verifySession(token)).status,
    "NATIVE_SESSION_DISABLED"
  );
});

test("Production activation rejected", () => {
  assert.throws(() =>
    createNativeSessionLifecycle({
      enabled: true
    })
  );
});

test("Invalid token never reaches upstream", async () => {

  let calls = 0;

  const api = fixture(async () => {
    calls++;
    return json(verified);
  });

  const result = await api.verifySession("invalid");

  assert.equal(result.success, false);
  assert.equal(calls, 0);
});

test("Existing server session endpoint reused", async () => {

  const api = fixture(async (url, options) => {

    assert.equal(
      url,
      "https://api.paisarule.com/owner/auth/session"
    );

    assert.equal(options.method, "GET");

    const headers = new Headers(options.headers);

    assert.equal(
      headers.get("authorization"),
      "Bearer " + token
    );

    assert.equal(headers.has("cookie"), false);

    return json(verified);
  });

  const result = await api.verifySession(token);

  assert.equal(result.success, true);
  assert.equal(result.ownerId, verified.ownerId);
  assert.equal(result.businessId, verified.businessId);
  assert.equal(result.branchId, verified.branchId);
});

test("Verified owner display identity preserved", async () => {

  const api = fixture(async () => json(verified));

  const result = await api.verifySession(token);

  assert.equal(result.username, verified.username);
  assert.equal(result.ownerName, verified.ownerName);
  assert.equal(result.businessName, verified.businessName);
  assert.equal(result.branchName, verified.branchName);
});

test("Unexpected session token excluded", async () => {

  const api = fixture(async () => json({
    ...verified,
    sessionToken: token
  }));

  const result = await api.verifySession(token);

  assert.equal(result.success, true);
  assert.equal("sessionToken" in result, false);
});

test("Invalid server session rejected", async () => {

  const api = fixture(async () => json({
    success: false,
    status: "SESSION_INVALID"
  }, 401));

  const result = await api.verifySession(token);

  assert.equal(result.success, false);
});

test("Expired server session rejected", async () => {

  const api = fixture(async () => json({
    ...verified,
    expiresAt: verified.databaseNow
  }));

  assert.equal(
    (await api.verifySession(token)).success,
    false
  );
});

test("Touch followed by full session verification", async () => {

  const calls = [];

  const api = fixture(async (url, options) => {

    calls.push({
      url,
      method: options.method
    });

    return url.endsWith("/touch")
      ? json(renewed)
      : json(verified);
  });

  const result = await api.renewSession(token);

  assert.equal(result.success, true);
  assert.equal(result.businessId, verified.businessId);

  assert.deepEqual(calls, [
    {
      url: "https://api.paisarule.com/owner/auth/session/touch",
      method: "POST"
    },
    {
      url: "https://api.paisarule.com/owner/auth/session",
      method: "GET"
    }
  ]);
});

test("Changed branch after renewal rejected", async () => {

  const api = fixture(async url =>
    url.endsWith("/touch")
      ? json(renewed)
      : json({
          ...verified,
          branchId: verified.businessId
        })
  );

  const result = await api.renewSession(token);

  assert.equal(result.success, false);
  assert.equal(
    result.status,
    "SESSION_REVALIDATION_FAILED"
  );
});

test("Logout uses exact issued session token", async () => {

  const api = fixture(async (url, options) => {

    assert.equal(
      url,
      "https://api.paisarule.com/owner/auth/session/logout"
    );

    assert.equal(options.method, "POST");

    assert.equal(
      new Headers(options.headers).get("authorization"),
      "Bearer " + token
    );

    return json({
      success: true,
      status: "OWNER_LOGGED_OUT"
    });
  });

  assert.equal(
    await api.revokeIssuedSession(token),
    true
  );
});

test("Unconfirmed logout not reported as success", async () => {

  const api = fixture(async () => json({
    success: false,
    status: "SESSION_SERVICE_UNAVAILABLE"
  }, 503));

  assert.equal(
    await api.revokeIssuedSession(token),
    false
  );
});

test("Network failure sanitized", async () => {

  const api = fixture(async () => {
    throw Error("private-server-detail");
  });

  const result = await api.verifySession(token);

  assert.equal(result.success, false);

  assert.equal(
    JSON.stringify(result).includes(
      "private-server-detail"
    ),
    false
  );
});

test("Login delivery uses existing lifecycle adapter", async () => {

  const api = fixture(async () => json(verified));

  const delivery = createNativeLoginDelivery({
    enabled: true,
    testOnly: true,
    verifySession: api.verifySession,
    revokeIssuedSession: api.revokeIssuedSession
  });

  const result = await delivery.deliver(login);

  assert.equal(result.success, true);
  assert.equal(result.ownerId, verified.ownerId);
  assert.equal(result.businessId, verified.businessId);
  assert.equal(result.databaseNow, verified.databaseNow);
});

test("Failed login verification invokes scoped logout", async () => {

  let logoutCalls = 0;

  const api = fixture(async url => {

    if (url.endsWith("/logout")) {
      logoutCalls++;

      return json({
        success: true,
        status: "OWNER_LOGGED_OUT"
      });
    }

    return json({
      success: false,
      status: "SESSION_INVALID"
    }, 401);
  });

  const delivery = createNativeLoginDelivery({
    enabled: true,
    testOnly: true,
    verifySession: api.verifySession,
    revokeIssuedSession: api.revokeIssuedSession
  });

  const result = await delivery.deliver(login);

  assert.equal(result.success, false);
  assert.equal(logoutCalls, 1);
  assert.equal("sessionToken" in result, false);
});