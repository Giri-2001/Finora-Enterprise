"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createOwnerWelcomeRecoveryHandoff
} = require("./ownerWelcomeRecoveryHandoff");

const id = "123e4567-e89b-42d3-a456-426614174000";
const messageId = "123e4567-e89b-42d3-a456-426614174001";
const setupUrl = "https://paisarule.com/setup?token=private";

function fixture(overrides = {}) {
  const calls = [];

  const options = {
    recoverInvitation: async () => {
      calls.push("recover");
      return {
        success: true,
        status: "INVITATION_REISSUED",
        registrationIntentId: id,
        setupUrl,
        deliveryStatus: "NOT_SENT"
      };
    },

    loadApprovedProfile: async () => {
      calls.push("profile");
      return {
        approvalStatus: "APPROVED",
        email: "owner@gmail.com",
        businessName: "Test Business",
        branchName: "Main",
        username: "testowner"
      };
    },

    buildWelcomeEmail: async input => {
      calls.push("build");
      assert.equal(input.setupUrl, setupUrl);
      return {
        subject: "Welcome",
        html: "<p>Welcome</p>"
      };
    },

    claimDelivery: async () => {
      calls.push("claim");
      return true;
    },

    sendMail: async message => {
      calls.push("send");
      assert.equal(message.to, "owner@gmail.com");

      return {
        accepted: true,
        messageId
      };
    },

    finalizeDelivery: async input => {
      calls.push("finalize");
      assert.equal(input.expectedStatus, "SENDING");
      return true;
    },

    ...overrides
  };

  const handoff =
    createOwnerWelcomeRecoveryHandoff(options);

  return { handoff, calls };
}

function request(overrides = {}) {
  return {
    authorized: true,
    operatorConfirmed: true,
    registrationIntentId: id,
    expectedTokenHash: "a".repeat(64),
    ...overrides
  };
}

test("successful delivery follows required sequence", async () => {
  const x = fixture();

  const result =
    await x.handoff.deliverRecoveredWelcome(request());

  assert.equal(result.status, "PROVIDER_ACCEPTED");
  assert.equal(result.success, true);

  assert.deepEqual(x.calls, [
    "recover",
    "profile",
    "build",
    "claim",
    "send",
    "finalize"
  ]);
});

test("unauthorized call does nothing", async () => {
  const x = fixture();

  const result =
    await x.handoff.deliverRecoveredWelcome(
      request({ authorized: false })
    );

  assert.equal(result.status, "RECOVERY_NOT_AUTHORIZED");
  assert.deepEqual(x.calls, []);
});

test("operator confirmation is required", async () => {
  const x = fixture();

  const result =
    await x.handoff.deliverRecoveredWelcome(
      request({ operatorConfirmed: false })
    );

  assert.equal(result.status, "RECOVERY_NOT_AUTHORIZED");
  assert.deepEqual(x.calls, []);
});

test("failed recovery never sends mail", async () => {
  const x = fixture({
    recoverInvitation: async () => ({
      success: false,
      status: "DELIVERY_RECONCILIATION_REQUIRED"
    })
  });

  const result =
    await x.handoff.deliverRecoveredWelcome(request());

  assert.equal(result.status, "INVITATION_NOT_REISSUED");
  assert.deepEqual(x.calls, []);
});

test("unapproved profile cannot receive mail", async () => {
  const x = fixture({
    loadApprovedProfile: async () => ({
      approvalStatus: "PENDING",
      email: "owner@gmail.com"
    })
  });

  const result =
    await x.handoff.deliverRecoveredWelcome(request());

  assert.equal(
    result.status,
    "PROFILE_UNCONFIRMED_RECOVERY_REQUIRED"
  );
  assert.ok(!x.calls.includes("send"));
});

test("unconfirmed claim prevents send", async () => {
  const x = fixture({
    claimDelivery: async () => false
  });

  const result =
    await x.handoff.deliverRecoveredWelcome(request());

  assert.equal(result.status, "DELIVERY_CLAIM_UNCONFIRMED");
  assert.ok(!x.calls.includes("send"));
});

test("uncertain transport is never successful", async () => {
  const x = fixture({
    sendMail: async () => {
      throw new Error("SIMULATED_TIMEOUT");
    },
    finalizeDelivery: async input => {
      assert.equal(
        input.nextStatus,
        "DELIVERY_UNCERTAIN"
      );
      return true;
    }
  });

  const result =
    await x.handoff.deliverRecoveredWelcome(request());

  assert.equal(result.success, false);
  assert.equal(result.status, "DELIVERY_UNCERTAIN");
});

test("finalization failure never claims success", async () => {
  const x = fixture({
    finalizeDelivery: async () => false
  });

  const result =
    await x.handoff.deliverRecoveredWelcome(request());

  assert.equal(result.success, false);
  assert.equal(result.status, "DELIVERY_STATE_UNCONFIRMED");
  assert.equal(result.setupUrl, undefined);
});

test("invalid dependencies are rejected", () => {
  assert.throws(
    () => createOwnerWelcomeRecoveryHandoff({
      recoverInvitation: async () => {}
    }),
    /TRUSTED_HANDOFF_DEPENDENCIES_REQUIRED/
  );
});