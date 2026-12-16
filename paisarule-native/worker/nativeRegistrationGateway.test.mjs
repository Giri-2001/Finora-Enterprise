import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

import {
  createNativeRegistrationGateway
} from "./nativeRegistrationGateway.mjs";

const require = createRequire(import.meta.url);

const {
  createRegistrationSignedGatewayCore
} = require(
  "../../paisarule-api/registrationSignedGatewayCore.js"
);

const base =
  "https://native-api.paisarule.com/native/v1";

const email = "testowner@gmail.com";
const username = "testowner";
const token = "a".repeat(64);

const intentId =
  "11111111-1111-4111-8111-111111111111";

const challengeId =
  "22222222-2222-4222-8222-222222222222";

const businessId =
  "33333333-3333-4333-8333-333333333333";

const branchId =
  "44444444-4444-4444-8444-444444444444";

const secretHex = "ab".repeat(32);

const profile = {
  businessName: "Test Business",
  branchArea: "Test Branch",
  ownerName: "Test Owner",
  whatsapp: "9999999999",
  username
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

function fixture(options = {}) {

  const calls = [];
  const nonces = new Set();

  const verifier =
    createRegistrationSignedGatewayCore({
      secret: Buffer.from(secretHex, "hex"),

      nonceStore: {
        async consumeOnce(key) {

          if (nonces.has(key)) return false;

          nonces.add(key);
          return true;
        }
      }
    });

  const gateway =
    createNativeRegistrationGateway({

      enabled: true,
      testOnly: true,
      secretHex,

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

        const headers =
          new Headers(config.headers);

        calls.push({
          path: target.pathname,
          method: config.method,
          headers
        });

        if (config.method === "GET") {

          assert.equal(
            target.pathname,
            "/registration/username-availability"
          );

          assert.equal(
            target.searchParams.get("username"),
            username
          );

          assert.match(
            headers.get(
              "x-paisarule-ingress-signature"
            ),
            /^[a-f0-9]{64}$/
          );

          return json({
            success: true,
            verified: true,
            username,
            available: true
          });
        }

        const input = {
          method: config.method,
          path: target.pathname,

          ip: headers.get(
            "x-paisarule-registration-ip"
          ),

          timestamp: headers.get(
            "x-paisarule-registration-time"
          ),

          nonce: headers.get(
            "x-paisarule-registration-nonce"
          ),

          body: Buffer.from(config.body),

          authorization:
            headers.get("authorization") || ""
        };

        // Verify the actual existing Railway
        // signature contract against synthetic data.

        assert.equal(
          await verifier.verify(
            input,
            headers.get(
              "x-paisarule-registration-signature"
            )
          ),
          true
        );

        assert.equal(
          headers.has("cookie"),
          false
        );

        const body = JSON.parse(
          input.body.toString("utf8")
        );

        switch (target.pathname) {

          case "/registration/intents":

            assert.equal(body.email, email);

            return json({
              success: true,
              status: "CREATED",
              registrationIntentId: intentId,
              bearerToken: token,
              email,
              expiresInSeconds: 900
            }, 201);

          case "/registration/otp/send":

            assert.equal(
              input.authorization,
              "Bearer " + token
            );

            assert.equal(
              body.registrationIntentId,
              intentId
            );

            return json({
              success: true,
              status: "OTP_SENT",
              challengeId
            });

          case "/registration/otp/verify":

            assert.equal(
              input.authorization,
              "Bearer " + token
            );

            assert.equal(
              body.challengeId,
              challengeId
            );

            assert.equal(body.otpCode, "123456");

            return json({
              success: true,
              status: "OTP_VERIFIED"
            });

          case "/registration/applications/submit":

            assert.equal(
              body.bearerToken,
              token
            );

            assert.deepEqual(
              body.profile,
              profile
            );

            return json({
              success: true,
              status: "PENDING",
              registrationIntentId: intentId,
              businessId,
              branchId
            }, 201);

          default:
            throw Error("UNEXPECTED_ROUTE");
        }
      },

      ...options
    });

  return { gateway, calls };
}

function post(path, body, bearer, extra = {}) {

  return new Request(base + path, {
    method: "POST",

    headers: {
      "Content-Type": "application/json",

      ...(bearer
        ? { Authorization: "Bearer " + bearer }
        : {}),

      ...extra
    },

    body: JSON.stringify(body)
  });
}

test("Registration gateway disabled by default", async () => {

  const gateway =
    createNativeRegistrationGateway();

  const response = await gateway.handle(
    new Request(
      base +
      "/registration/username-availability?username=testowner"
    )
  );

  assert.equal(response.status, 503);
});

test("Production activation blocked", () => {

  assert.throws(() =>
    createNativeRegistrationGateway({
      enabled: true
    })
  );
});

test("Trusted ingress mandatory", async () => {

  const { gateway, calls } = fixture({
    resolveTrustedIngress: async () => ({
      verified: false
    })
  });

  const response = await gateway.handle(
    post("/registration/intents", { email })
  );

  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("Username availability uses existing gateway", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    new Request(
      base +
      "/registration/username-availability?username=testowner"
    )
  );

  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.verified, true);
  assert.equal(data.available, true);
  assert.equal(calls.length, 1);
});

test("Username rate limit and Retry-After preserved", async () => {

  const { gateway } = fixture({
    upstreamFetch: async () => json({
      success: false,
      verified: false,
      error: "RATE_LIMITED"
    }, 429, {
      "Retry-After": "60"
    })
  });

  const response = await gateway.handle(
    new Request(
      base +
      "/registration/username-availability?username=testowner"
    )
  );

  assert.equal(response.status, 429);
  assert.equal(
    response.headers.get("retry-after"),
    "60"
  );
});

test("Registration intent contract and HMAC verified", async () => {

  const { gateway } = fixture();

  const response = await gateway.handle(
    post("/registration/intents", { email })
  );

  const data = await response.json();

  assert.equal(response.status, 201);
  assert.equal(data.status, "CREATED");
  assert.equal(data.bearerToken, token);
  assert.equal(data.expiresInSeconds, 900);
});

test("OTP send requires registration bearer", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    post("/registration/otp/send", {
      registrationIntentId: intentId,
      email
    })
  );

  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
});

test("OTP send uses existing signed contract", async () => {

  const { gateway } = fixture();

  const response = await gateway.handle(
    post("/registration/otp/send", {
      registrationIntentId: intentId,
      email
    }, token)
  );

  assert.equal(response.status, 200);

  assert.equal(
    (await response.json()).challengeId,
    challengeId
  );
});

test("OTP verification uses existing signed contract", async () => {

  const { gateway } = fixture();

  const response = await gateway.handle(
    post("/registration/otp/verify", {
      registrationIntentId: intentId,
      email,
      challengeId,
      otpCode: "123456"
    }, token)
  );

  assert.equal(response.status, 200);

  assert.equal(
    (await response.json()).status,
    "OTP_VERIFIED"
  );
});

test("Business submission preserves existing PENDING contract", async () => {

  const { gateway } = fixture();

  const response = await gateway.handle(
    post("/registration/applications/submit", {
      registrationIntentId: intentId,
      email,
      challengeId,
      bearerToken: token,
      profile
    })
  );

  const data = await response.json();

  assert.equal(response.status, 201);
  assert.equal(data.status, "PENDING");
  assert.equal(data.businessId, businessId);
  assert.equal(data.branchId, branchId);
});

test("Complete synthetic registration sequence", async () => {

  const { gateway, calls } = fixture();

  let response = await gateway.handle(
    new Request(
      base +
      "/registration/username-availability?username=testowner"
    )
  );

  assert.equal(response.status, 200);

  response = await gateway.handle(
    post("/registration/intents", { email })
  );

  const session = await response.json();

  assert.equal(response.status, 201);

  response = await gateway.handle(
    post("/registration/otp/send", {
      registrationIntentId:
        session.registrationIntentId,
      email
    }, session.bearerToken)
  );

  const challenge = await response.json();

  assert.equal(response.status, 200);

  response = await gateway.handle(
    post("/registration/otp/verify", {
      registrationIntentId:
        session.registrationIntentId,
      email,
      challengeId: challenge.challengeId,
      otpCode: "123456"
    }, session.bearerToken)
  );

  assert.equal(response.status, 200);

  response = await gateway.handle(
    post("/registration/applications/submit", {
      registrationIntentId:
        session.registrationIntentId,
      email,
      challengeId: challenge.challengeId,
      bearerToken: session.bearerToken,
      profile
    })
  );

  assert.equal(response.status, 201);

  assert.equal(
    (await response.json()).status,
    "PENDING"
  );

  assert.equal(calls.length, 5);
});

test("Client-supplied signature and IP not forwarded", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    post("/registration/intents", { email }, null, {
      "cf-connecting-ip": "198.51.100.20",
      "x-paisarule-registration-signature":
        "0".repeat(64)
    })
  );

  assert.equal(response.status, 201);

  assert.equal(
    calls[0].headers.get(
      "x-paisarule-registration-ip"
    ),
    "192.0.2.10"
  );

  assert.notEqual(
    calls[0].headers.get(
      "x-paisarule-registration-signature"
    ),
    "0".repeat(64)
  );
});

test("Worker subrequest denied", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    post("/registration/intents", { email }, null, {
      "cf-worker": "untrusted"
    })
  );

  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("Admin routes remain inaccessible", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    post(
      "/registration/admin/applications/review",
      {}
    )
  );

  assert.notEqual(response.status, 200);
  assert.equal(calls.length, 0);
});

test("Local automatic submit remains inaccessible", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    post("/registration/automatic/submit", {})
  );

  assert.notEqual(response.status, 201);
  assert.equal(calls.length, 0);
});

test("Password setup remains separately gated", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    post("/registration/owner/setup-password", {})
  );

  assert.equal(response.status, 404);
  assert.equal(calls.length, 0);
});

test("Invalid upstream redirects rejected", async () => {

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
    post("/registration/intents", { email })
  );

  assert.equal(response.status, 502);
});

test("Oversized body rejected by existing gateway", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    post("/registration/intents", {
      email: "a".repeat(70000)
    })
  );

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});