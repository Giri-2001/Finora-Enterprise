"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createOwnerWelcomeDeliveryOrchestrator
} = require("./ownerWelcomeDeliveryOrchestrator");

const ID =
  "11111111-1111-4111-8111-111111111111";

const MESSAGE_ID =
  "11111111-1111-4111-8111-111111111112";

function fixture(options = {}) {
  const calls = [];
  const saved = [];

  const orchestrator =
    createOwnerWelcomeDeliveryOrchestrator({
      enabled: options.enabled === true,
      activationReady: options.ready === true,

      async issueInvitation() {
        calls.push("issue");

        if (options.issuanceFailure) {
          return { success: false };
        }

        return {
          success: true,
          status: "INVITATION_CREATED",
          registrationIntentId: ID,
          email: "owner@gmail.com",
          businessName: "Test Business 1",
          branchName: "Test Branch 1",
          username: "testowner",
          setupUrl:
            "https://paisarule.com/setup-password?token=" +
            "A".repeat(43)
        };
      },

      async claimDelivery() {
        calls.push("claim");
        return options.claimFailure !== true;
      },

      async sendMail(message) {
        calls.push("send");

        assert.equal(
          message.to,
          "owner@gmail.com"
        );

        assert.match(
          message.text,
          /Test Business 1/
        );

        assert.match(
          message.text,
          /testowner/
        );

        if (options.transportThrows) {
          throw new Error("MOCK_NETWORK_TIMEOUT");
        }

        return options.receipt === undefined
          ? { accepted: true, messageId: MESSAGE_ID }
          : options.receipt;
      },

      async finalizeDelivery(value) {
        calls.push("finalize");
        saved.push(value);

        return options.finalizeFailure !== true;
      }
    });

  return { orchestrator, calls, saved };
}

async function run(options = {}) {
  const state = fixture(options);

  const result = await state.orchestrator.deliver({
    authorized: true,
    registrationIntentId: ID
  });

  return { result, ...state };
}

test("01 disabled by default", async () => {
  const output = await run();

  assert.equal(
    output.result.status,
    "DELIVERY_DISABLED"
  );

  assert.deepEqual(output.calls, []);
});

test("02 activation endpoint readiness required", async () => {
  const output = await run({
    enabled: true
  });

  assert.equal(
    output.result.status,
    "DELIVERY_DISABLED"
  );

  assert.deepEqual(output.calls, []);
});

test("03 accepted provider receipt", async () => {
  const output = await run({
    enabled: true,
    ready: true
  });

  assert.equal(output.result.success, true);
  assert.equal(
    output.result.status,
    "PROVIDER_ACCEPTED"
  );

  assert.deepEqual(
    output.calls,
    ["issue", "claim", "send", "finalize"]
  );

  assert.equal(
    output.saved[0].providerMessageId,
    MESSAGE_ID
  );
});

test("04 explicit provider rejection", async () => {
  const output = await run({
    enabled: true,
    ready: true,
    receipt: { accepted: false }
  });

  assert.equal(
    output.result.status,
    "DELIVERY_FAILED"
  );
  assert.equal(output.saved[0].providerMessageId, null);
});

test("05 network timeout is uncertain", async () => {
  const output = await run({
    enabled: true,
    ready: true,
    transportThrows: true
  });

  assert.equal(
    output.result.status,
    "DELIVERY_UNCERTAIN"
  );
});

test("06 unconfirmed response is uncertain", async () => {
  const output = await run({
    enabled: true,
    ready: true,
    receipt: {
      accepted: true,
      messageId: "malformed"
    }
  });

  assert.equal(
    output.result.status,
    "DELIVERY_UNCERTAIN"
  );
});

test("07 claim failure prevents email", async () => {
  const output = await run({
    enabled: true,
    ready: true,
    claimFailure: true
  });

  assert.equal(
    output.result.status,
    "DELIVERY_CLAIM_UNCONFIRMED"
  );

  assert.equal(
    output.calls.includes("send"),
    false
  );
});

test("08 issuance failure prevents email", async () => {
  const output = await run({
    enabled: true,
    ready: true,
    issuanceFailure: true
  });

  assert.equal(
    output.result.status,
    "INVITATION_NOT_CREATED"
  );

  assert.deepEqual(output.calls, ["issue"]);
});

test("09 persistence failure is not success", async () => {
  const output = await run({
    enabled: true,
    ready: true,
    finalizeFailure: true
  });

  assert.equal(
    output.result.status,
    "DELIVERY_STATE_UNCONFIRMED"
  );

  assert.equal(output.result.success, false);
});

test("10 unauthorized request cannot issue", async () => {
  const state = fixture({
    enabled: true,
    ready: true
  });

  const result = await state.orchestrator.deliver({
    authorized: false,
    registrationIntentId: ID
  });

  assert.equal(
    result.status,
    "ADMIN_AUTHORIZATION_REQUIRED"
  );

  assert.deepEqual(state.calls, []);
});

test("11 invalid UUID cannot issue", async () => {
  const state = fixture({
    enabled: true,
    ready: true
  });

  const result = await state.orchestrator.deliver({
    authorized: true,
    registrationIntentId: "invalid"
  });

  assert.equal(
    result.status,
    "INVALID_REGISTRATION_INTENT_ID"
  );

  assert.deepEqual(state.calls, []);
});

test("12 never return credentials or setup URL", async () => {
  const output = await run({
    enabled: true,
    ready: true
  });

  const serialized = JSON.stringify(output.result);

  assert.equal(
    serialized.includes("setup-password"),
    false
  );

  assert.equal(
    serialized.includes("owner@gmail.com"),
    false
  );

  assert.deepEqual(
    Object.keys(output.result).sort(),
    ["status", "success"]
  );
});