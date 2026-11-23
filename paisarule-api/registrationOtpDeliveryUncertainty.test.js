"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationOtpResendIntegration
} = require("./registrationOtpResendIntegration");

const ID = "123e4567-e89b-42d3-a456-426614174000";
const REQUEST = "123e4567-e89b-42d3-a456-426614174001";
const CHALLENGE = "123e4567-e89b-42d3-a456-426614174002";
const RECEIPT = "123e4567-e89b-42d3-a456-426614174003";

const input = {
  registrationIntentId: ID,
  email: "owner@gmail.com",
  bearerToken: "a".repeat(64),
  trustedIp: "127.0.0.1"
};

const env = {
  PAISARULE_RESEND_API_KEY: "re_" + "k".repeat(32),
  PAISARULE_REGISTRATION_OTP_SECRET: "O".repeat(40),
  PAISARULE_REGISTRATION_RATE_SECRET: "R".repeat(40),
  PAISARULE_REGISTRATION_INTENT_TOKEN_SECRET:
    "T".repeat(40)
};

function fixture(mode) {
  const state = {
    checkouts: 0,
    releases: 0,
    fetches: 0,
    finalizations: 0,
    evidence: null,
    issued: 0
  };

  const pool = {
    async connect() {
      state.checkouts++;

      return {
        async query() {
          throw new Error("DB_ACCESS_NOT_ALLOWED");
        },
        release() {
          state.releases++;
        }
      };
    }
  };

  const issueOtp = async () => {
    state.issued++;

    return {
      status: "ISSUED",
      registrationIntentId: ID,
      requestId: REQUEST,
      challengeId: CHALLENGE,
      otpCode: "123456"
    };
  };

  const fetchImpl = async () => {
    state.fetches++;

    if (mode === "NETWORK_FAILURE") {
      throw new Error("PRIVATE_NETWORK_DETAILS");
    }

    if (mode === "HTTP_500") {
      return {
        status: 500,
        async json() {
          return { error: "internal" };
        }
      };
    }

    if (mode === "MALFORMED_200") {
      return {
        status: 200,
        async json() {
          return { id: null };
        }
      };
    }

    if (mode === "HTTP_403") {
      return {
        status: 403,
        async json() {
          return { error: "forbidden" };
        }
      };
    }

    return {
      status: 200,
      async json() {
        return { id: RECEIPT };
      }
    };
  };

  const finalizeDelivery = async args => {
    state.finalizations++;
    state.evidence = args;

    return {
      status: "FINALIZED",
      deliveryStatus: args.outcome
    };
  };

  const service = createRegistrationOtpResendIntegration({
    pool,
    env,
    fetchImpl,
    issueOtp,
    finalizeDelivery
  });

  return { service, state };
}

async function expectUncertain(mode) {
  const { service, state } = fixture(mode);
  const response = await service.send(input);

  assert.equal(
    response.status,
    "DELIVERY_CONFIRMATION_PENDING"
  );

  assert.equal(state.issued, 1);
  assert.equal(state.fetches, 1);

  // No false FAILED or SENT database write.
  assert.equal(state.finalizations, 0);
  assert.equal(state.evidence, null);

  assert.equal(state.checkouts, 1);
  assert.equal(state.releases, 1);

  const publicText = JSON.stringify(response);

  assert.equal(publicText.includes("123456"), false);
  assert.equal(publicText.includes(input.bearerToken), false);
  assert.equal(publicText.includes(input.email), false);
  assert.equal(
    publicText.includes("PRIVATE_NETWORK_DETAILS"),
    false
  );

  return response;
}

test("01 network failure remains PENDING", async () => {
  await expectUncertain("NETWORK_FAILURE");
});

test("02 Resend HTTP 500 remains PENDING", async () => {
  await expectUncertain("HTTP_500");
});

test("03 malformed HTTP 200 remains PENDING", async () => {
  await expectUncertain("MALFORMED_200");
});

test("04 explicit HTTP 403 marks FAILED only", async () => {
  const { service, state } = fixture("HTTP_403");

  const result = await service.send(input);

  assert.equal(result.status, "DELIVERY_UNAVAILABLE");
  assert.equal(state.finalizations, 1);
  assert.equal(state.evidence.outcome, "FAILED");
  assert.equal(state.evidence.providerMessageId, null);
  assert.equal(state.checkouts, 2);
  assert.equal(state.releases, 2);
});

test("05 valid provider receipt finalizes SENT", async () => {
  const { service, state } = fixture("SUCCESS");

  const result = await service.send(input);

  assert.equal(result.status, "OTP_SENT");
  assert.equal(result.challengeId, CHALLENGE);
  assert.equal(state.finalizations, 1);
  assert.equal(state.evidence.outcome, "SENT");
  assert.equal(state.evidence.providerMessageId, RECEIPT);
  assert.equal(state.checkouts, 2);
  assert.equal(state.releases, 2);
});