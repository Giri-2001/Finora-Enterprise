"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationOtpVerifyAdapter
} = require("./registrationOtpVerifyAdapter");

const ID = "123e4567-e89b-42d3-a456-426614174000";
const CHALLENGE = "123e4567-e89b-42d3-a456-426614174001";
const TOKEN = "a".repeat(64);

const secrets = {
  otpSecret: "O".repeat(40),
  rateSecret: "R".repeat(40),
  tokenSecret: "T".repeat(40)
};

const request = {
  method: "POST",
  requestTarget: "/registration/otp/verify",
  contentType: "application/json",
  bodyBytes: 200,
  authorization: "Bearer " + TOKEN,
  body: {
    registrationIntentId: ID,
    email: "owner@gmail.com",
    challengeId: CHALLENGE,
    otpCode: "012345"
  }
};

function fixture(options = {}) {
  const state = {
    checkouts: 0,
    releases: 0,
    verificationCalls: 0,
    args: null
  };

  const pool = {
    async connect() {
      state.checkouts++;

      if (options.connectionError) {
        throw new Error("PRIVATE_DB_PASSWORD");
      }

      return {
        async query() {
          throw new Error("UNEXPECTED_DATABASE_QUERY");
        },
        release() {
          state.releases++;
        }
      };
    }
  };

  const verifyAtomic = async args => {
    state.verificationCalls++;
    state.args = args;

    if (options.verifyError) {
      throw new Error("PRIVATE_OTP_OR_DB_ERROR");
    }

    return options.outcome || { status: "VERIFIED" };
  };

  const adapter = createRegistrationOtpVerifyAdapter({
    pool,
    verifyAtomic,
    ...secrets
  });

  return { adapter, state };
}

test("01 verified OTP returns success", async () => {
  const { adapter } = fixture();
  const result = await adapter.submit(request);

  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body, {
    success: true,
    status: "OTP_VERIFIED"
  });
});

test("02 exact atomic arguments forwarded", async () => {
  const { adapter, state } = fixture();

  await adapter.submit(request);

  assert.equal(state.args.registrationIntentId, ID);
  assert.equal(state.args.email, "owner@gmail.com");
  assert.equal(state.args.challengeId, CHALLENGE);
  assert.equal(state.args.code, "012345");
  assert.equal(state.args.bearerToken, TOKEN);
  assert.equal(state.args.otpSecret, secrets.otpSecret);
  assert.equal(state.args.rateSecret, secrets.rateSecret);
  assert.equal(state.args.tokenSecret, secrets.tokenSecret);
  assert.equal(typeof state.args.client.query, "function");
});

test("03 successful client released", async () => {
  const { adapter, state } = fixture();

  await adapter.submit(request);

  assert.equal(state.checkouts, 1);
  assert.equal(state.releases, 1);
  assert.equal(state.verificationCalls, 1);
});

test("04 incorrect OTP returns sanitized failure", async () => {
  const { adapter } = fixture({
    outcome: {
      status: "INCORRECT",
      remainingAttempts: 3
    }
  });

  const result = await adapter.submit(request);

  assert.equal(result.statusCode, 400);
  assert.equal(result.body.status, "OTP_NOT_VERIFIED");
  assert.equal(
    Object.hasOwn(result.body, "remainingAttempts"),
    false
  );
});

test("05 locked OTP returns 429", async () => {
  const { adapter } = fixture({
    outcome: {
      status: "LOCKED",
      remainingAttempts: 0
    }
  });

  const result = await adapter.submit(request);

  assert.equal(result.statusCode, 429);
  assert.equal(result.body.status, "OTP_VERIFY_LOCKED");
});

test("06 unauthorized and undelivered sanitized", async () => {
  for (const status of [
    "UNAUTHORIZED",
    "EXPIRED",
    "DELIVERY_PENDING",
    "DELIVERY_FAILED",
    "REVOKED",
    "MISSING"
  ]) {
    const { adapter } = fixture({
      outcome: { status }
    });

    const result = await adapter.submit(request);

    assert.equal(result.statusCode, 400);
    assert.equal(result.body.status, "OTP_NOT_VERIFIED");
  }
});

test("07 invalid bearer blocked before DB", async () => {
  const { adapter, state } = fixture();

  const result = await adapter.submit({
    ...request,
    authorization: "Bearer invalid"
  });

  assert.equal(result.statusCode, 400);
  assert.equal(state.checkouts, 0);
});

test("08 invalid OTP blocked before DB", async () => {
  const { adapter, state } = fixture();

  const result = await adapter.submit({
    ...request,
    body: {
      ...request.body,
      otpCode: "12345"
    }
  });

  assert.equal(result.statusCode, 400);
  assert.equal(state.checkouts, 0);
});

test("09 invalid route and method blocked", async () => {
  for (const change of [
    { method: "GET" },
    { requestTarget: "/registration/otp/verify?x=1" }
  ]) {
    const { adapter, state } = fixture();
    const result = await adapter.submit({
      ...request,
      ...change
    });

    assert.equal(result.statusCode, 400);
    assert.equal(state.checkouts, 0);
  }
});

test("10 atomic exception sanitized and released", async () => {
  const { adapter, state } = fixture({
    verifyError: true
  });

  const result = await adapter.submit(request);

  assert.equal(result.statusCode, 503);
  assert.equal(state.releases, 1);
  assert.equal(
    JSON.stringify(result).includes("PRIVATE_OTP_OR_DB_ERROR"),
    false
  );
});

test("11 connection error sanitized", async () => {
  const { adapter, state } = fixture({
    connectionError: true
  });

  const result = await adapter.submit(request);

  assert.equal(result.statusCode, 503);
  assert.equal(state.releases, 0);
  assert.equal(
    JSON.stringify(result).includes("PRIVATE_DB_PASSWORD"),
    false
  );
});

test("12 weak or duplicate secrets blocked", () => {
  const pool = { connect: async () => {} };
  const verifyAtomic = async () => ({ status: "VERIFIED" });

  for (const changes of [
    { otpSecret: "short" },
    { rateSecret: "" },
    { tokenSecret: "O".repeat(40) }
  ]) {
    assert.throws(() =>
      createRegistrationOtpVerifyAdapter({
        pool,
        verifyAtomic,
        ...secrets,
        ...changes
      })
    );
  }
});