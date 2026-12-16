"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createNativeOwnerHttpsClient
} = require("./nativeOwnerHttpsClient.cjs");

const base =
  "https://native-api.paisarule.com/native/v1";

const token = "a".repeat(64);

const credentials = {
  username: "testowner",
  password: "SyntheticPassword123!"
};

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

const loginData = {
  ...owner,
  status: "OWNER_LOGGED_IN",
  sessionToken: token,
  sessionId: "44444444-4444-4444-8444-444444444444"
};

function json(data, status = 200) {

  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json"
    }
  });
}

function fixture(options = {}) {

  const calls = [];

  const client = createNativeOwnerHttpsClient({

    enabled: true,
    testOnly: true,
    monotonicNow: () => 1000,

    fetchImpl: async (url, config) => {

      calls.push({
        url,
        method: config.method
      });

      assert.equal(config.redirect, "error");
      assert.equal(config.credentials, "omit");

      const headers = new Headers(config.headers);

      assert.equal(headers.has("cookie"), false);
      assert.equal(headers.has("origin"), false);

      if (url === base + "/owner/auth/login") {

        assert.equal(
          headers.has("authorization"), false
        );

        assert.deepEqual(
          JSON.parse(config.body),
          credentials
        );

        return json(
          options.loginData || loginData,
          options.loginStatus || 200
        );
      }

      assert.equal(
        headers.get("authorization"),
        "Bearer " + token
      );

      if (url === base + "/owner/auth/session") {
        return json(options.verified || owner);
      }

      if (url === base + "/owner/auth/session/logout") {

        return options.logoutFailure
          ? json({
              success: false
            }, 503)

          : json({
              success: true,
              status: "OWNER_LOGGED_OUT"
            });
      }

      throw Error("UNEXPECTED_ENDPOINT");
    },

    ...(options.dependencies || {})
  });

  return { client, calls };
}

test("Client disabled by default", async () => {

  const client =
    createNativeOwnerHttpsClient();

  assert.equal(
    (await client.login(credentials)).status,
    "NATIVE_CLIENT_DISABLED"
  );
});

test("Production activation blocked", () => {

  assert.throws(() =>
    createNativeOwnerHttpsClient({
      enabled: true
    })
  );
});

test("Verified login reaches private vault", async () => {

  const { client, calls } = fixture();

  const result = await client.login(credentials);

  assert.equal(result.success, true);
  assert.equal(result.businessId, owner.businessId);
  assert.equal(result.ownerName, owner.ownerName);

  assert.equal(
    JSON.stringify(result).includes(token),
    false
  );

  assert.equal(calls.length, 2);
});

test("No token getter or generic request API", () => {

  const { client } = fixture();

  assert.deepEqual(
    Object.keys(client).sort(),
    ["login", "logout", "touchSession", "verifySession"]
  );
});

test("Caller supplied owner scope rejected", async () => {

  const { client, calls } = fixture();

  const result = await client.login({
    ...credentials,
    ownerId: owner.ownerId
  });

  assert.equal(result.success, false);
  assert.equal(calls.length, 0);
});

test("Existing active session conflict preserved", async () => {

  const { client, calls } = fixture({
    loginStatus: 409,

    loginData: {
      success: false,
      status: "ALREADY_LOGGED_IN"
    }
  });

  assert.equal(
    (await client.login(credentials)).status,
    "ALREADY_LOGGED_IN"
  );

  assert.equal(calls.length, 1);
});

test("Invalid credentials preserved", async () => {

  const { client } = fixture({
    loginStatus: 401,
    loginData: {
      success: false,
      status: "INVALID_CREDENTIALS"
    }
  });

  assert.equal(
    (await client.login(credentials)).status,
    "INVALID_CREDENTIALS"
  );
});

test("Duplicate login blocked", async () => {

  const { client, calls } = fixture();

  assert.equal(
    (await client.login(credentials)).success,
    true
  );

  assert.equal(
    (await client.login(credentials)).status,
    "SESSION_ALREADY_PRESENT"
  );

  assert.equal(calls.length, 2);
});

test("Wrong business scope triggers cleanup", async () => {

  const { client, calls } = fixture({

    verified: {
      ...owner,
      businessId: owner.branchId
    }
  });

  assert.equal(
    (await client.login(credentials)).success,
    false
  );

  assert.ok(
    calls.some(call =>
      call.url.endsWith("/logout")
    )
  );
});

test("Unconfirmed cleanup blocks another login", async () => {

  const { client } = fixture({

    verified: {
      ...owner,
      branchId: owner.businessId
    },

    logoutFailure: true
  });

  assert.equal(
    (await client.login(credentials)).status,
    "SESSION_CLEANUP_REQUIRED"
  );

  assert.equal(
    (await client.login(credentials)).status,
    "SESSION_ALREADY_PRESENT"
  );
});

test("Session verification returns metadata only", async () => {

  const { client } = fixture();

  await client.login(credentials);

  const result = await client.verifySession();

  assert.equal(result.success, true);
  assert.equal(result.ownerId, owner.ownerId);
  assert.equal("sessionToken" in result, false);
});

test("Successful logout clears private session", async () => {

  const { client } = fixture();

  await client.login(credentials);

  assert.equal(
    (await client.logout()).status,
    "OWNER_LOGGED_OUT"
  );

  assert.equal(
    (await client.verifySession()).status,
    "SESSION_REQUIRED"
  );
});

test("Unconfirmed logout is not reported as success", async () => {

  const { client } = fixture({
    logoutFailure: true
  });

  await client.login(credentials);

  assert.equal(
    (await client.logout()).status,
    "LOGOUT_UNCONFIRMED"
  );

  assert.equal(
    (await client.login(credentials)).status,
    "SESSION_ALREADY_PRESENT"
  );
});

test("Redirect response denied", async () => {

  const { client } = fixture({

    dependencies: {
      fetchImpl: async () =>
        new Response(null, {
          status: 302,
          headers: {
            Location: "https://example.invalid"
          }
        })
    }
  });

  assert.equal(
    (await client.login(credentials)).success,
    false
  );
});

test("Network timeout is bounded", async () => {

  const { client } = fixture({

    dependencies: {
      timeoutMs: 100,
      fetchImpl: async () =>
        new Promise(() => {})
    }
  });

  assert.equal(
    (await client.login(credentials)).status,
    "LOGIN_OUTCOME_UNCONFIRMED"
  );
});

test("Oversized response denied", async () => {

  const { client } = fixture({

    dependencies: {
      fetchImpl: async () => json({
        data: "a".repeat(20000)
      })
    }
  });

  assert.equal(
    (await client.login(credentials)).success,
    false
  );
});

test("Disabled actual Worker does not create session", async () => {

  const { default: worker } =
    await import("../worker/worker.mjs");

  const { client } = fixture({

    dependencies: {

      fetchImpl: async (url, config) =>
        worker.fetch(
          new Request(url, config),
          { PAISARULE_NATIVE_ENABLED: "0" }
        )
    }
  });

  assert.equal(
    (await client.login(credentials)).success,
    false
  );

  assert.equal(
    (await client.verifySession()).status,
    "SESSION_REQUIRED"
  );
});