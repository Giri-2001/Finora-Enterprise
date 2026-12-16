import test from "node:test";
import assert from "node:assert/strict";

import {
  createNativeGatewayRuntime
} from "./nativeGatewayRuntime.mjs";

const endpoint =
  "https://native-test.invalid/native/v1/owner/auth/login";

const credentials = {
  username: "testowner",
  password: "MockPassword123!"
};

function request(
  data = credentials,
  url = endpoint
) {
  return new Request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(data)
  });
}

function json(data, status) {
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

function runtime(fetcher, options = {}) {
  return createNativeGatewayRuntime({
    enabled: true,
    testOnly: true,
    secretHex: "ab".repeat(32),

    resolveTrustedIngress: async () => ({
      verified: true,
      clientIp: "192.0.2.10"
    }),

    upstreamFetch: fetcher,

    ...options
  });
}

test("Runtime disabled by default", async () => {
  const app = createNativeGatewayRuntime();

  assert.equal(
    (await app.handle(request())).status,
    503
  );
});

test("Non-test activation denied", () => {
  assert.throws(() =>
    createNativeGatewayRuntime({
      enabled: true
    }),
    /LOCAL_TEST_MODE_REQUIRED/
  );
});

test("Trusted dependencies required", () => {
  assert.throws(() =>
    createNativeGatewayRuntime({
      enabled: true,
      testOnly: true
    }),
    /SERVER_DEPENDENCIES_REQUIRED/
  );
});

test("Unexpected origin rejected", async () => {
  const app = runtime(async () => {
    throw Error("MUST_NOT_RUN");
  });

  const result = await app.handle(request(
    credentials,
    "https://example.invalid/native/v1/owner/auth/login"
  ));

  assert.equal(result.status, 400);
});

test("Unverified ingress blocks upstream", async () => {
  let calls = 0;

  const app = runtime(async () => {
    calls++;
    return json({}, 503);
  }, {
    resolveTrustedIngress: async () => ({
      verified: false
    })
  });

  const result = await app.handle(request());

  assert.equal(result.status, 403);
  assert.equal(calls, 0);
});

test("Complete signed authentication flow", async () => {
  let calls = 0;

  const app = runtime(async (url, options) => {

    calls++;

    assert.equal(
      url,
      "https://api.paisarule.com/owner/auth/login"
    );

    assert.equal(options.method, "POST");

    assert.match(
      options.headers[
        "x-paisarule-owner-auth-signature"
      ],
      /^[a-f0-9]{64}$/
    );

    assert.deepEqual(
      JSON.parse(
        new TextDecoder().decode(options.body)
      ),
      credentials
    );

    return json({
      success: false,
      status: "INVALID_CREDENTIALS"
    }, 401);
  });

  const result = await app.handle(request());

  assert.equal(calls, 1);
  assert.equal(result.status, 401);
});

test("Single active session conflict preserved", async () => {
  const app = runtime(async () => json({
    success: false,
    status: "ALREADY_LOGGED_IN"
  }, 409));

  const result = await app.handle(request());

  assert.equal(result.status, 409);

  assert.equal(
    (await result.json()).status,
    "ALREADY_LOGGED_IN"
  );
});

test("Rate limit preserved end to end", async () => {
  const app = runtime(async () => json({
    success: false,
    status: "RATE_LIMITED"
  }, 429));

  const result = await app.handle(request());

  assert.equal(result.status, 429);
});

test("Caller supplied scope blocks upstream", async () => {
  let calls = 0;

  const app = runtime(async () => {
    calls++;
    return json({}, 503);
  });

  const result = await app.handle(request({
    ...credentials,
    ownerId: "fake-owner"
  }));

  assert.equal(result.status, 400);
  assert.equal(calls, 0);
});

test("No session token exposed", async () => {
  const token = "a".repeat(64);

  const app = runtime(async () => json({
    success: true,
    status: "OWNER_LOGGED_IN",
    sessionToken: token
  }, 200));

  const result = await app.handle(request());
  const body = await result.text();

  assert.equal(result.status, 503);
  assert.equal(body.includes(token), false);
});

test("Upstream failure handled safely", async () => {
  const app = runtime(async () => {
    throw Error("private-server-detail");
  });

  const result = await app.handle(request());

  assert.equal(result.status, 503);

  assert.equal(
    (await result.text())
      .includes("private-server-detail"),
    false
  );
});

test("Unknown route ignored", async () => {
  const app = runtime(async () => {
    throw Error("MUST_NOT_RUN");
  });

  assert.equal(
    await app.handle(
      new Request("https://native-test.invalid/")
    ),
    null
  );
});