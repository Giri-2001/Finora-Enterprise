"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createNativeRegistrationHttpsClient
} = require("./nativeRegistrationHttpsClient.cjs");

const base =
  "https://native-api.paisarule.com/native/v1";

const email = "testowner@gmail.com";
const username = "testowner";

const token = "a".repeat(64);
const recoveryToken = "b".repeat(64);

const intentId =
  "11111111-1111-4111-8111-111111111111";

const challengeId =
  "22222222-2222-4222-8222-222222222222";

const authorizationId =
  "33333333-3333-4333-8333-333333333333";

const profile = {
  businessName: "Test Business",
  branchArea: "Test Branch",
  ownerName: "Test Owner",
  whatsapp: "9999999999",
  username
};

const password = "SyntheticPassword123!";

function json(data, status = 200, headers = {}) {

  return new Response(JSON.stringify(data), {
    status,

    headers: {
      "Content-Type": "application/json",
      ...headers
    }
  });
}

function fixture(options = {}) {

  const calls = [];
  let clock = 1000;
  let failSubmit = false;

  const client =
    createNativeRegistrationHttpsClient({

      enabled: true,
      testOnly: true,

      monotonicNow: () => clock,

      fetchImpl: async (url, config) => {

        assert.ok(url.startsWith(base + "/"));

        assert.equal(config.redirect, "error");
        assert.equal(config.credentials, "omit");

        const path =
          new URL(url).pathname
            .replace("/native/v1", "");

        const headers =
          new Headers(config.headers);

        const data = config.body
          ? JSON.parse(config.body)
          : null;

        calls.push(path);

        assert.equal(headers.has("cookie"), false);

        switch (path) {

          case "/registration/username-availability":

            assert.equal(config.method, "GET");

            return json({
              success: true,
              verified: true,
              username:
                new URL(url).searchParams.get("username"),
              available: true
            });

          case "/registration/intents":

            assert.deepEqual(data, { email });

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
              headers.get("authorization"),
              "Bearer " + token
            );

            assert.equal(
              data.registrationIntentId,
              intentId
            );

            return json({
              success: true,
              status: "OTP_SENT",
              challengeId
            });

          case "/registration/otp/verify":

            assert.equal(
              headers.get("authorization"),
              "Bearer " + token
            );

            assert.equal(data.otpCode, "123456");

            return json({
              success: true,
              status: "OTP_VERIFIED"
            });

          case "/registration/applications/submit":

            assert.equal(data.bearerToken, token);
            assert.deepEqual(data.profile, profile);

            if (failSubmit) {
              throw Error("RESPONSE_LOST");
            }

            return json({
              success: true,
              status: "PENDING",
              registrationIntentId: intentId
            }, 201);

          case "/registration/owner/setup-password":

            return json({
              success: true,
              status: "PASSWORD_SETUP_COMPLETE"
            });

          case "/owner/auth/recovery/request":

            assert.deepEqual(data, {
              username,
              email
            });

            return json({
              status: "ACCEPTED",
              challengeId
            });

          case "/owner/auth/recovery/verify":

            assert.equal(data.code, "123456");
            assert.equal(data.challengeId, challengeId);

            return json({
              status: "VERIFIED",
              challengeId,
              authorizationId,
              authorizationToken: recoveryToken
            });

          case "/owner/auth/recovery/reset":

            assert.equal(
              data.authorizationToken,
              recoveryToken
            );

            assert.equal(
              data.authorizationId,
              authorizationId
            );

            return json({
              status: "RESET",
              notificationAccepted: true
            });

          default:

            throw Error("UNKNOWN_ENDPOINT");
        }
      },

      ...options
    });

  return {
    client,
    calls,

    advance: ms => {
      clock += ms;
    },

    loseSubmitResponse: () => {
      failSubmit = true;
    }
  };
}

async function verifiedRegistration(client) {

  assert.equal(
    (await client.beginRegistration(email)).success,
    true
  );

  assert.equal(
    (await client.sendRegistrationOtp()).success,
    true
  );

  assert.equal(
    (await client.verifyRegistrationOtp("123456"))
      .success,
    true
  );
}

test("Disabled by default", async () => {

  const client =
    createNativeRegistrationHttpsClient();

  assert.equal(
    (await client.checkUsername(username)).status,
    "NATIVE_CLIENT_DISABLED"
  );
});

test("Production activation blocked", () => {

  assert.throws(() =>
    createNativeRegistrationHttpsClient({
      enabled: true
    })
  );
});

test("Username availability confirmed", async () => {

  const { client } = fixture();

  const result =
    await client.checkUsername(username);

  assert.equal(result.verified, true);
  assert.equal(result.available, true);
});

test("Invalid username rejected locally", async () => {

  const { client, calls } = fixture();

  assert.equal(
    (await client.checkUsername("ab")).success,
    false
  );

  assert.equal(calls.length, 0);
});

test("Registration token remains private", async () => {

  const { client } = fixture();

  const result =
    await client.beginRegistration(email);

  assert.equal(result.status, "CREATED");
  assert.equal("bearerToken" in result, false);
});

test("Complete synthetic business registration", async () => {

  const { client, calls } = fixture();

  await client.checkUsername(username);
  await verifiedRegistration(client);

  const result =
    await client.submitBusiness(profile);

  assert.equal(result.status, "PENDING");

  assert.equal(calls.length, 5);
});

test("Submit requires verified OTP", async () => {

  const { client, calls } = fixture();

  await client.beginRegistration(email);

  assert.equal(
    (await client.submitBusiness(profile)).status,
    "VERIFIED_OTP_REQUIRED"
  );

  assert.equal(calls.length, 1);
});

test("Expired intent cannot send OTP", async () => {

  const f = fixture();

  await f.client.beginRegistration(email);

  f.advance(901000);

  assert.equal(
    (await f.client.sendRegistrationOtp()).status,
    "REGISTRATION_REQUIRED"
  );
});

test("Resend invalidates previous OTP verification", async () => {

  const { client } = fixture();

  await verifiedRegistration(client);
  await client.sendRegistrationOtp();

  assert.equal(
    (await client.submitBusiness(profile)).status,
    "VERIFIED_OTP_REQUIRED"
  );
});

test("Unconfirmed submit prevents duplicate submission", async () => {

  const f = fixture();

  await verifiedRegistration(f.client);

  f.loseSubmitResponse();

  assert.equal(
    (await f.client.submitBusiness(profile)).status,
    "REQUEST_UNCONFIRMED"
  );

  assert.equal(
    (await f.client.submitBusiness(profile)).status,
    "SUBMISSION_RECONCILIATION_REQUIRED"
  );
});

test("Password setup response preserved", async () => {

  const { client } = fixture();

  assert.equal(
    (await client.setupPassword(
      "a".repeat(43),
      password,
      password
    )).status,
    "PASSWORD_SETUP_COMPLETE"
  );
});

test("Password mismatch blocked locally", async () => {

  const { client, calls } = fixture();

  assert.equal(
    (await client.setupPassword(
      "a".repeat(43),
      password,
      "DifferentPassword123!"
    )).success,
    false
  );

  assert.equal(calls.length, 0);
});

test("Recovery authorization remains private", async () => {

  const { client } = fixture();

  await client.requestRecovery(username, email);

  const result =
    await client.verifyRecoveryOtp("123456");

  assert.equal(result.status, "VERIFIED");

  assert.equal(
    "authorizationToken" in result,
    false
  );
});

test("Complete synthetic password recovery", async () => {

  const { client } = fixture();

  await client.requestRecovery(username, email);
  await client.verifyRecoveryOtp("123456");

  assert.equal(
    (await client.resetPassword(
      password,
      password
    )).status,
    "RESET"
  );
});

test("Reset requires verified authorization", async () => {

  const { client, calls } = fixture();

  assert.equal(
    (await client.resetPassword(
      password,
      password
    )).status,
    "RECOVERY_AUTHORIZATION_REQUIRED"
  );

  assert.equal(calls.length, 0);
});

test("Recovery resend cooldown", async () => {

  const f = fixture();

  await f.client.requestRecovery(username, email);

  assert.equal(
    (await f.client.requestRecovery(
      username,
      email
    )).status,
    "RESEND_COOLDOWN"
  );

  f.advance(61000);

  assert.equal(
    (await f.client.requestRecovery(
      username,
      email
    )).status,
    "ACCEPTED"
  );
});

test("Server rate limiting preserved", async () => {

  const { client } = fixture({

    fetchImpl: async () =>
      json({}, 429, {
        "Retry-After": "60"
      })
  });

  const result =
    await client.checkUsername(username);

  assert.equal(result.status, "RATE_LIMITED");
  assert.equal(result.retryAfterSeconds, 60);
});

test("Network deadline enforced", async () => {

  const { client } = fixture({

    timeoutMs: 100,

    fetchImpl: async () =>
      new Promise(() => {})
  });

  assert.equal(
    (await client.checkUsername(username)).status,
    "REQUEST_UNCONFIRMED"
  );
});

test("No generic transport or token getter", () => {

  const { client } = fixture();

  assert.equal(Object.keys(client).length, 9);
  assert.equal("fetch" in client, false);
  assert.equal("getToken" in client, false);
});

test("Disabled actual Worker cannot create registration", async () => {

  const { default: worker } =
    await import("../worker/worker.mjs");

  const { client } = fixture({

    fetchImpl: async (url, config) =>
      worker.fetch(
        new Request(url, config),
        { PAISARULE_NATIVE_ENABLED: "0" }
      )
  });

  assert.equal(
    (await client.beginRegistration(email)).success,
    false
  );

  assert.equal(
    (await client.sendRegistrationOtp()).status,
    "REGISTRATION_REQUIRED"
  );
});