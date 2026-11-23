"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationOtpDeliveryOrchestrator
} = require("./registrationOtpDeliveryOrchestrator");

const ID = "123e4567-e89b-42d3-a456-426614174000";
const REQUEST = "123e4567-e89b-42d3-a456-426614174001";
const CHALLENGE = "123e4567-e89b-42d3-a456-426614174002";
const TOKEN = "a".repeat(64);

const secrets = {
  otpSecret: "O".repeat(40),
  rateSecret: "R".repeat(40),
  tokenSecret: "T".repeat(40)
};

const input = {
  registrationIntentId: ID,
  email: "owner@gmail.com",
  bearerToken: TOKEN,
  trustedIp: "127.0.0.1"
};

function fixture(options = {}) {
  const state = {
    events: [],
    checkouts: 0,
    releases: 0,
    sent: null,
    evidence: null,
    issueArgs: null
  };

  const pool = {
    async connect() {
      state.checkouts++;
      state.events.push("CONNECT");

      if (options.connectFailure) {
        throw new Error("PRIVATE_DATABASE_ERROR");
      }

      return {
        async query() {},
        release() {
          state.releases++;
          state.events.push("RELEASE");
        }
      };
    }
  };

  const issueOtp = async args => {
    state.events.push("ISSUE");
    state.issueArgs = args;

    if (options.issueFailure) {
      throw new Error("PRIVATE_ISSUE_ERROR");
    }

    if (options.issueStatus) {
      return { status: options.issueStatus };
    }

    return {
      status: "ISSUED",
      registrationIntentId: ID,
      requestId: REQUEST,
      challengeId: CHALLENGE,
      otpCode: "123456"
    };
  };

  const mailAdapter = {
    async deliver(message) {
      state.events.push("MAIL");
      state.sent = message;

      if (options.mailThrows) {
        throw new Error("PRIVATE_MAIL_ERROR");
      }

      return options.mailResult || {
        status: "PROVIDER_ACCEPTED",
        providerMessageId: "provider-001"
      };
    }
  };

  const finalizeDelivery = async args => {
    state.events.push("FINALIZE");
    state.evidence = args;

    if (options.finalizeFailure) {
      throw new Error("PRIVATE_FINALIZE_ERROR");
    }

    if (options.stale) {
      return { status: "STALE_OR_FINALIZED" };
    }

    return {
      status: "FINALIZED",
      deliveryStatus: args.outcome
    };
  };

  const service = createRegistrationOtpDeliveryOrchestrator({
    pool,
    mailAdapter,
    issueOtp,
    finalizeDelivery,
    ...secrets
  });

  return { service, state };
}

test("01 success requires finalized evidence", async () => {
  const { service } = fixture();

  const result = await service.send(input);

  assert.equal(result.status, "OTP_SENT");
  assert.equal(result.challengeId, CHALLENGE);
  assert.equal(result.expiresInSeconds, 600);
});

test("02 DB client released before mail I/O", async () => {
  const { service, state } = fixture();

  await service.send(input);

  assert.deepEqual(state.events, [
    "CONNECT", "ISSUE", "RELEASE",
    "MAIL", "CONNECT", "FINALIZE", "RELEASE"
  ]);
});

test("03 exact challenge evidence binding", async () => {
  const { service, state } = fixture();

  await service.send(input);

  assert.equal(state.evidence.registrationIntentId, ID);
  assert.equal(state.evidence.requestId, REQUEST);
  assert.equal(state.evidence.challengeId, CHALLENGE);
  assert.equal(state.evidence.outcome, "SENT");
  assert.equal(
    state.evidence.providerMessageId,
    "provider-001"
  );
});

test("04 failed mail writes FAILED only", async () => {
  const { service, state } = fixture({
    mailResult: { status: "DELIVERY_FAILED" }
  });

  const result = await service.send(input);

  assert.equal(result.status, "DELIVERY_UNAVAILABLE");
  assert.equal(state.evidence.outcome, "FAILED");
  assert.equal(state.evidence.providerMessageId, null);
});

test("05 DB finalize failure never claims sent", async () => {
  const { service } = fixture({
    finalizeFailure: true
  });

  const result = await service.send(input);

  assert.equal(
    result.status,
    "DELIVERY_CONFIRMATION_PENDING"
  );
});

test("06 stale evidence never claims sent", async () => {
  const { service } = fixture({
    stale: true
  });

  const result = await service.send(input);

  assert.equal(
    result.status,
    "DELIVERY_CONFIRMATION_PENDING"
  );
});

test("07 issuance denied prevents mail", async () => {
  const { service, state } = fixture({
    issueStatus: "UNAUTHORIZED"
  });

  const result = await service.send(input);

  assert.equal(result.status, "OTP_REQUEST_NOT_ACCEPTED");
  assert.equal(state.sent, null);
  assert.equal(state.releases, 1);
});

test("08 invalid token avoids all I/O", async () => {
  const { service, state } = fixture();

  const result = await service.send({
    ...input,
    bearerToken: "invalid"
  });

  assert.equal(result.status, "INVALID_REQUEST");
  assert.equal(state.checkouts, 0);
  assert.equal(state.sent, null);
});

test("09 issue failure sanitized", async () => {
  const { service, state } = fixture({
    issueFailure: true
  });

  const result = await service.send(input);

  assert.equal(result.status, "OTP_ISSUANCE_UNAVAILABLE");
  assert.equal(state.releases, 1);
  assert.equal(
    JSON.stringify(result).includes("PRIVATE_ISSUE_ERROR"),
    false
  );
});

test("10 mail exception fails without leaking", async () => {
  const { service } = fixture({
    mailThrows: true
  });

  const result = await service.send(input);

  assert.equal(result.status, "DELIVERY_UNAVAILABLE");
  assert.equal(
    JSON.stringify(result).includes("PRIVATE_MAIL_ERROR"),
    false
  );
});

test("11 invalid provider acknowledgement stays pending", async () => {
  const { service, state } = fixture({
    mailResult: {
      status: "PROVIDER_ACCEPTED",
      providerMessageId: ""
    }
  });

  const result = await service.send(input);

  assert.equal(
    result.status,
    "DELIVERY_CONFIRMATION_PENDING"
  );
  assert.equal(state.evidence, null);
});

test("12 output excludes OTP and bearer token", async () => {
  const { service, state } = fixture();

  const result = await service.send(input);

  assert.equal(Object.isFrozen(result), true);
  assert.equal(state.sent.otpCode, "123456");

  const output = JSON.stringify(result);

  assert.equal(output.includes("123456"), false);
  assert.equal(output.includes(TOKEN), false);
  assert.equal(output.includes("owner@gmail.com"), false);
});