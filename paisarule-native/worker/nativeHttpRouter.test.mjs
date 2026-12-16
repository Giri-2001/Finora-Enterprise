import test from "node:test";
import assert from "node:assert/strict";

import {
  createNativeHttpRouter
} from "./nativeHttpRouter.mjs";

const base =
  "https://native-api.paisarule.com";

const prefix =
  "/native/v1/owner/auth";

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
  databaseNow: "2026-01-01T10:00:01.000Z",
  expiresAt: "2026-01-01T11:00:01.000Z"
};

const loginData = {
  ...identity,
  status: "OWNER_LOGGED_IN",
  sessionId: "44444444-4444-4444-8444-444444444444",
  sessionToken: token
};

function fixture(overrides = {}) {

  const calls = [];

  const auth = {

    login: async credentials => {

      calls.push("login");

      assert.equal(
        credentials.username,
        "testowner"
      );

      return loginData;
    },

    verifySession: async value => {

      calls.push("verify");
      assert.equal(value, token);

      return identity;
    },

    touch: async value => {

      calls.push("touch");
      assert.equal(value, token);

      return {
        success: true,
        status: "OWNER_SESSION_RENEWED",
        ownerId: identity.ownerId,
        branchId: identity.branchId,
        databaseNow: identity.databaseNow,
        expiresAt: identity.expiresAt
      };
    },

    logout: async value => {

      calls.push("logout");
      assert.equal(value, token);

      return {
        success: true,
        status: "OWNER_LOGGED_OUT"
      };
    },

    ...overrides
  };

  const router = createNativeHttpRouter({
    enabled: true,
    testOnly: true,
    auth
  });

  return { router, calls };
}

function loginRequest(
  data = {
    username: "testowner",
    password: "MockPassword123!"
  },
  headers = {}
) {

  return new Request(
    base + prefix + "/login",
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        ...headers
      },

      body: JSON.stringify(data)
    }
  );
}

function sessionRequest(
  suffix = "",
  method = "GET"
) {

  return new Request(
    base + prefix + "/session" + suffix,
    {
      method,
      headers: {
        Authorization: "Bearer " + token
      }
    }
  );
}

test("Router disabled by default", async () => {

  const router = createNativeHttpRouter();

  assert.equal(
    (await router.handle(loginRequest())).status,
    503
  );
});

test("Production activation blocked", () => {

  assert.throws(() =>
    createNativeHttpRouter({
      enabled: true
    })
  );
});

test("Existing Website origin denied", async () => {

  const { router } = fixture();

  const response = await router.handle(
    new Request(
      "https://paisarule.com" + prefix + "/login"
    )
  );

  assert.equal(response.status, 403);
});

test("Unknown route rejected", async () => {

  const { router } = fixture();

  const response = await router.handle(
    new Request(base + "/unknown")
  );

  assert.equal(response.status, 404);
});

test("Wrong method rejected", async () => {

  const { router } = fixture();

  const response = await router.handle(
    new Request(base + prefix + "/login")
  );

  assert.equal(response.status, 405);
});

test("Browser cookie rejected", async () => {

  const { router, calls } = fixture();

  const response = await router.handle(
    loginRequest(undefined, {
      Cookie: "test=value"
    })
  );

  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("Caller Origin header rejected", async () => {

  const { router } = fixture();

  const response = await router.handle(
    loginRequest(undefined, {
      Origin: "https://paisarule.com"
    })
  );

  assert.equal(response.status, 403);
});

test("Caller owner identity rejected", async () => {

  const { router, calls } = fixture();

  const response = await router.handle(
    loginRequest({
      username: "testowner",
      password: "MockPassword123!",
      ownerId: "untrusted"
    })
  );

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("Oversized credential body rejected", async () => {

  const { router, calls } = fixture();

  const response = await router.handle(
    loginRequest({
      username: "testowner",
      password: "a".repeat(2000)
    })
  );

  assert.equal(response.status, 413);
  assert.equal(calls.length, 0);
});

test("Verified login response delivered", async () => {

  const { router } = fixture();

  const response =
    await router.handle(loginRequest());

  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.status, "OWNER_LOGGED_IN");
  assert.equal(data.sessionToken, token);
  assert.equal(data.businessId, identity.businessId);

  assert.equal(
    response.headers.get("cache-control"),
    "no-store"
  );

  assert.equal(
    response.headers.has(
      "access-control-allow-origin"
    ),
    false
  );
});

test("Active session conflict preserved", async () => {

  const { router, calls } = fixture({
    login: async () => ({
      success: false,
      status: "ALREADY_LOGGED_IN"
    })
  });

  const response =
    await router.handle(loginRequest());

  assert.equal(response.status, 409);
  assert.equal(calls.includes("logout"), false);
});

test("Malformed issued login triggers cleanup", async () => {

  const { router, calls } = fixture({
    login: async () => ({
      ...loginData,
      businessId: "invalid"
    })
  });

  const response =
    await router.handle(loginRequest());

  assert.equal(response.status, 503);
  assert.equal(calls.includes("logout"), true);

  assert.equal(
    "sessionToken" in await response.json(),
    false
  );
});

test("Missing bearer rejected", async () => {

  const { router, calls } = fixture();

  const response = await router.handle(
    new Request(base + prefix + "/session")
  );

  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
});

test("Session verification excludes token", async () => {

  const { router } = fixture({
    verifySession: async () => ({
      ...identity,
      sessionToken: token
    })
  });

  const response = await router.handle(
    sessionRequest()
  );

  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.businessId, identity.businessId);
  assert.equal("sessionToken" in result, false);
});

test("Touch verifies scope before and after renewal", async () => {

  const { router, calls } = fixture();

  const response = await router.handle(
    sessionRequest("/touch", "POST")
  );

  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.status, "OWNER_SESSION_RENEWED");

  assert.equal(
    result.businessId,
    identity.businessId
  );

  assert.deepEqual(
    calls,
    ["verify", "touch", "verify"]
  );
});

test("Changed business after renewal rejected", async () => {

  let verified = 0;

  const { router } = fixture({
    verifySession: async () => {

      verified++;

      return verified === 1
        ? identity
        : {
            ...identity,
            businessId: identity.branchId
          };
    }
  });

  const response = await router.handle(
    sessionRequest("/touch", "POST")
  );

  assert.equal(response.status, 503);
});

test("Explicit logout uses exact token", async () => {

  const { router, calls } = fixture();

  const response = await router.handle(
    sessionRequest("/logout", "POST")
  );

  assert.equal(response.status, 200);
  assert.deepEqual(calls, ["logout"]);
});

test("Unconfirmed logout fails closed", async () => {

  const { router } = fixture({
    logout: async () => ({
      success: false,
      status: "SESSION_SERVICE_UNAVAILABLE"
    })
  });

  const response = await router.handle(
    sessionRequest("/logout", "POST")
  );

  assert.equal(response.status, 503);
});

test("Internal error details sanitized", async () => {

  const { router } = fixture({
    login: async () => {
      throw Error("private-server-detail");
    }
  });

  const response =
    await router.handle(loginRequest());

  assert.equal(response.status, 503);

  assert.equal(
    (await response.text())
      .includes("private-server-detail"),
    false
  );
});