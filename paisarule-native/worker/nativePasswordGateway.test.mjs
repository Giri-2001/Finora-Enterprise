import test from "node:test";
import assert from "node:assert/strict";

import {
  createNativePasswordGateway
} from "./nativePasswordGateway.mjs";

const BASE =
  "https://native-api.paisarule.com/native/v1";

const setupPath =
  "/registration/owner/setup-password";

const recoveryPath =
  "/owner/auth/recovery/";

const challengeId =
  "11111111-1111-4111-8111-111111111111";

const authorizationId =
  "22222222-2222-4222-8222-222222222222";

const authorizationToken = "a".repeat(64);

const identity = {
  username: "testowner",
  email: "testowner@gmail.com"
};

const setup = {
  token: "a".repeat(43),
  password: "SyntheticPassword123!",
  confirmPassword: "SyntheticPassword123!"
};

const verify = {
  ...identity,
  challengeId,
  code: "123456"
};

const reset = {
  ...identity,
  challengeId,
  authorizationId,
  authorizationToken,
  newPassword: "SyntheticNewPassword123!",
  confirmPassword: "SyntheticNewPassword123!"
};

function json(data, status = 200, extra = {}) {

  return new Response(
    JSON.stringify(data),
    {
      status,
      headers: {
        "Content-Type": "application/json",
        ...extra
      }
    }
  );
}

function post(path, payload, headers = {}) {

  return new Request(BASE + path, {
    method: "POST",

    headers: {
      "Content-Type": "application/json",
      ...headers
    },

    body: JSON.stringify(payload)
  });
}

function fixture(options = {}) {

  const calls = [];

  const gateway =
    createNativePasswordGateway({

      enabled: true,
      testOnly: true,

      // Synthetic test key only.
      secretHex: "ab".repeat(32),

      resolveTrustedIngress: async () => ({
        verified: true,
        clientIp: "192.0.2.10"
      }),

      upstreamFetch: async (url, config) => {

        const target = new URL(url);

        assert.equal(
          target.origin,
          "https://api.paisarule.com"
        );

        assert.equal(config.method, "POST");
        assert.equal(config.redirect, "manual");

        const headers =
          new Headers(config.headers);

        assert.match(
          headers.get(
            "x-paisarule-owner-auth-signature"
          ),
          /^[a-f0-9]{64}$/
        );

        assert.equal(headers.has("cookie"), false);

        const payload = JSON.parse(
          new TextDecoder().decode(config.body)
        );

        calls.push({
          path: target.pathname,
          headers
        });

        switch (target.pathname) {

          case setupPath:

            assert.deepEqual(payload, setup);

            return json({
              success: true,
              status: "PASSWORD_SETUP_COMPLETE"
            });

          case recoveryPath + "request":

            assert.deepEqual(payload, identity);

            return json({
              status: "ACCEPTED",
              challengeId,
              resendAfterSeconds: 60
            });

          case recoveryPath + "verify":

            assert.deepEqual(payload, verify);

            return json({
              status: "VERIFIED",
              challengeId,
              authorizationId,
              authorizationToken
            });

          case recoveryPath + "reset":

            assert.deepEqual(payload, reset);

            return json({
              status: "RESET",
              notificationAccepted: true
            });

          default:

            throw Error("UNEXPECTED_TEST_ROUTE");
        }
      },

      ...options
    });

  return { gateway, calls };
}

test("Password gateway disabled by default", async () => {

  const gateway = createNativePasswordGateway();

  const response =
    await gateway.handle(post(setupPath, setup));

  assert.equal(response.status, 503);
});

test("Production activation blocked", () => {

  assert.throws(() =>
    createNativePasswordGateway({
      enabled: true
    })
  );
});

test("Trusted dependencies required", () => {

  assert.throws(() =>
    createNativePasswordGateway({
      enabled: true,
      testOnly: true
    })
  );
});

test("Unverified ingress blocked", async () => {

  const { gateway, calls } = fixture({
    resolveTrustedIngress: async () => ({
      verified: false
    })
  });

  const response = await gateway.handle(
    post(setupPath, setup)
  );

  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("Password setup uses existing signer", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    post(setupPath, setup)
  );

  assert.equal(response.status, 200);

  assert.equal(
    (await response.json()).status,
    "PASSWORD_SETUP_COMPLETE"
  );

  assert.equal(calls.length, 1);
});

test("Recovery request preserves ACCEPTED contract", async () => {

  const { gateway } = fixture();

  const response = await gateway.handle(
    post(recoveryPath + "request", identity)
  );

  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.status, "ACCEPTED");
  assert.equal(data.challengeId, challengeId);
  assert.equal(data.resendAfterSeconds, 60);
});

test("Recovery verify preserves authorization contract", async () => {

  const { gateway } = fixture();

  const response = await gateway.handle(
    post(recoveryPath + "verify", verify)
  );

  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.status, "VERIFIED");
  assert.equal(data.challengeId, challengeId);

  assert.equal(
    data.authorizationToken,
    authorizationToken
  );
});

test("Recovery reset preserves RESET contract", async () => {

  const { gateway } = fixture();

  const response = await gateway.handle(
    post(recoveryPath + "reset", reset)
  );

  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.status, "RESET");
  assert.equal(data.notificationAccepted, true);
});

test("Complete synthetic password recovery", async () => {

  const { gateway, calls } = fixture();

  const first = await gateway.handle(
    post(recoveryPath + "request", identity)
  );

  const challenge = await first.json();

  assert.equal(challenge.status, "ACCEPTED");

  const second = await gateway.handle(
    post(recoveryPath + "verify", {
      ...identity,
      challengeId: challenge.challengeId,
      code: "123456"
    })
  );

  const authorization = await second.json();

  assert.equal(authorization.status, "VERIFIED");

  const third = await gateway.handle(
    post(recoveryPath + "reset", {
      ...reset,

      authorizationId:
        authorization.authorizationId,

      authorizationToken:
        authorization.authorizationToken
    })
  );

  assert.equal(
    (await third.json()).status,
    "RESET"
  );

  assert.deepEqual(
    calls.map(call => call.path),
    [
      recoveryPath + "request",
      recoveryPath + "verify",
      recoveryPath + "reset"
    ]
  );
});

const invalidCases = [

  [
    "Invalid setup token",
    setupPath,
    { ...setup, token: "invalid" }
  ],

  [
    "Short password",
    setupPath,
    {
      ...setup,
      password: "short",
      confirmPassword: "short"
    }
  ],

  [
    "Password mismatch",
    setupPath,
    {
      ...setup,
      confirmPassword: "DifferentPassword123!"
    }
  ],

  [
    "Invalid recovery username",
    recoveryPath + "request",
    { ...identity, username: "ab" }
  ],

  [
    "Non-Gmail recovery address",
    recoveryPath + "request",
    { ...identity, email: "test@example.com" }
  ],

  [
    "Invalid recovery OTP",
    recoveryPath + "verify",
    { ...verify, code: "12345" }
  ],

  [
    "Invalid challenge ID",
    recoveryPath + "verify",
    { ...verify, challengeId: "invalid" }
  ],

  [
    "Missing reset authorization token",
    recoveryPath + "reset",
    { ...reset, authorizationToken: "" }
  ],

  [
    "Caller supplied owner identity",
    recoveryPath + "request",
    { ...identity, ownerId: "untrusted" }
  ]
];

for (const [name, path, payload] of invalidCases) {

  test(name + " rejected before upstream", async () => {

    const { gateway, calls } = fixture();

    const response = await gateway.handle(
      post(path, payload)
    );

    assert.equal(response.status, 400);
    assert.equal(calls.length, 0);
  });
}

test("Owner session bearer not accepted", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    post(recoveryPath + "request", identity, {
      Authorization: "Bearer " + "b".repeat(64)
    })
  );

  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("Browser cookie rejected", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    post(setupPath, setup, {
      Cookie: "test=value"
    })
  );

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("Worker subrequest rejected", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    post(setupPath, setup, {
      "cf-worker": "untrusted"
    })
  );

  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("Oversized request rejected", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    post(setupPath, {
      ...setup,
      password: "a".repeat(2000)
    })
  );

  assert.equal(response.status, 413);
  assert.equal(calls.length, 0);
});

test("Rate limiting and Retry-After preserved", async () => {

  const { gateway } = fixture({

    upstreamFetch: async () => json(
      {
        success: false,
        status: "RATE_LIMITED"
      },
      429,
      { "Retry-After": "60" }
    )
  });

  const response = await gateway.handle(
    post(recoveryPath + "request", identity)
  );

  assert.equal(response.status, 429);

  assert.equal(
    response.headers.get("retry-after"),
    "60"
  );
});

test("Upstream redirect denied", async () => {

  const { gateway } = fixture({

    upstreamFetch: async () =>
      new Response(null, {
        status: 302,
        headers: {
          Location: "https://example.invalid"
        }
      })
  });

  const response = await gateway.handle(
    post(setupPath, setup)
  );

  assert.equal(response.status, 502);
});

test("Response is not cacheable", async () => {

  const { gateway } = fixture();

  const response = await gateway.handle(
    post(recoveryPath + "verify", verify)
  );

  assert.equal(
    response.headers.get("cache-control"),
    "no-store"
  );
});

test("Registration submit is not handled here", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    post("/registration/applications/submit", {})
  );

  assert.equal(response.status, 404);
  assert.equal(calls.length, 0);
});

test("Network failure does not expose internal details", async () => {

  const { gateway } = fixture({

    upstreamFetch: async () => {
      throw Error("private-server-detail");
    }
  });

  const response = await gateway.handle(
    post(recoveryPath + "request", identity)
  );

  assert.equal(response.status, 503);

  assert.equal(
    (await response.text())
      .includes("private-server-detail"),
    false
  );
});