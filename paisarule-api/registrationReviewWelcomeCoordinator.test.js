"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationReviewWelcomeCoordinator
} = require("./registrationReviewWelcomeCoordinator");

function makeCoordinator({
  reviewResult = { success: true, status: "APPROVED" },
  deliveryResult = {
    success: true,
    status: "PROVIDER_ACCEPTED"
  },
  deliveryThrows = false
} = {}) {
  let reviewCalls = 0;
  let deliveryCalls = 0;

  const coordinator =
    createRegistrationReviewWelcomeCoordinator({
      pool: {},
      review: async () => {
        reviewCalls++;
        return reviewResult;
      },
      deliverWelcome: async () => {
        deliveryCalls++;
        if (deliveryThrows) {
          throw new Error("SIMULATED_NETWORK_FAILURE");
        }
        return deliveryResult;
      }
    });

  return {
    coordinator,
    counts: () => ({ reviewCalls, deliveryCalls })
  };
}

const id = "123e4567-e89b-42d3-a456-426614174000";

function request(decision = "APPROVED") {
  return {
    authorized: true,
    registrationIntentId: id,
    decision,
    reviewerId: "PAISARULE_ADMIN"
  };
}

test("unauthorized calls cannot review or deliver", async () => {
  const x = makeCoordinator();
  const result = await x.coordinator.reviewAndDeliver({
    ...request(),
    authorized: false
  });

  assert.equal(result.status, "UNAUTHORIZED");
  assert.deepEqual(x.counts(), {
    reviewCalls: 0,
    deliveryCalls: 0
  });
});

test("invalid decisions fail closed", async () => {
  const x = makeCoordinator();
  const result = await x.coordinator.reviewAndDeliver({
    ...request(),
    decision: "PENDING"
  });

  assert.equal(result.status, "INVALID_REVIEW_REQUEST");
  assert.equal(x.counts().reviewCalls, 0);
});

test("approved registration invokes welcome once", async () => {
  const x = makeCoordinator();
  const result = await x.coordinator.reviewAndDeliver(
    request()
  );

  assert.equal(result.status, "APPROVED");
  assert.equal(result.welcomeStatus, "PROVIDER_ACCEPTED");
  assert.deepEqual(x.counts(), {
    reviewCalls: 1,
    deliveryCalls: 1
  });
});

test("rejected registration never sends welcome", async () => {
  const x = makeCoordinator({
    reviewResult: {
      success: true,
      status: "REJECTED"
    }
  });

  const result = await x.coordinator.reviewAndDeliver(
    request("REJECTED")
  );

  assert.equal(result.status, "REJECTED");
  assert.equal(x.counts().deliveryCalls, 0);
});

test("unconfirmed approval never sends welcome", async () => {
  const x = makeCoordinator({
    reviewResult: {
      success: false,
      status: "ALREADY_REVIEWED"
    }
  });

  const result = await x.coordinator.reviewAndDeliver(
    request()
  );

  assert.equal(result.status, "REVIEW_NOT_CONFIRMED");
  assert.equal(x.counts().deliveryCalls, 0);
});

test("email transport failure never reverses approval", async () => {
  const x = makeCoordinator({
    deliveryThrows: true
  });

  const result = await x.coordinator.reviewAndDeliver(
    request()
  );

  assert.equal(result.success, true);
  assert.equal(result.status, "APPROVED");
  assert.equal(
    result.welcomeStatus,
    "DELIVERY_REQUIRES_RECOVERY"
  );
});

test("uncertain email is not called delivered", async () => {
  const x = makeCoordinator({
    deliveryResult: {
      success: false,
      status: "DELIVERY_UNCERTAIN"
    }
  });

  const result = await x.coordinator.reviewAndDeliver(
    request()
  );

  assert.equal(result.status, "APPROVED");
  assert.equal(result.welcomeStatus, "DELIVERY_UNCERTAIN");
});

test("invalid dependencies are rejected", () => {
  assert.throws(
    () => createRegistrationReviewWelcomeCoordinator({
      pool: {},
      review: async () => {}
    }),
    /TRUSTED_COORDINATOR_DEPENDENCIES_REQUIRED/
  );
});