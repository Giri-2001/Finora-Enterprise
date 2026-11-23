"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationAutoApprovalWorker
} = require("./registrationAutoApprovalWorker");

const {
  createRegistrationReviewWelcomeCoordinator
} = require("./registrationReviewWelcomeCoordinator");

const registrationIntentId =
  "123e4567-e89b-42d3-a456-426614174000";

function fakePool() {
  let queries = 0;

  return {
    async query(sql) {
      queries++;

      assert.match(
        sql,
        /INTERVAL '24 hours'/
      );

      return {
        rows: [
          { registration_intent_id: registrationIntentId }
        ]
      };
    },

    counts() {
      return queries;
    }
  };
}

test(
  "auto approval routes confirmed approval to welcome",
  async () => {
    const pool = fakePool();

    let reviews = 0;
    let deliveries = 0;

    const coordinator =
      createRegistrationReviewWelcomeCoordinator({
        pool,

        review: async (input) => {
          reviews++;

          assert.equal(
            input.registrationIntentId,
            registrationIntentId
          );

          assert.equal(
            input.reviewerId,
            "system:auto-approval"
          );

          return {
            success: true,
            status: "APPROVED"
          };
        },

        deliverWelcome: async () => {
          deliveries++;

          return {
            success: true,
            status: "PROVIDER_ACCEPTED"
          };
        }
      });

    const worker = createRegistrationAutoApprovalWorker({
      pool,

      review: async () => {
        throw new Error(
          "LEGACY_REVIEW_MUST_NOT_RUN"
        );
      },

      reviewAndDeliver: coordinator.reviewAndDeliver
    });

    const result = await worker.runOnce();

    assert.equal(result.status, "COMPLETED");
    assert.equal(result.approved, 1);
    assert.equal(result.failed, 0);
    assert.equal(reviews, 1);
    assert.equal(deliveries, 1);
    assert.equal(pool.counts(), 1);
  }
);

test(
  "failed approval never triggers welcome delivery",
  async () => {
    const pool = fakePool();

    let deliveries = 0;

    const coordinator =
      createRegistrationReviewWelcomeCoordinator({
        pool,

        review: async () => ({
          success: false,
          status: "NOT_FOUND"
        }),

        deliverWelcome: async () => {
          deliveries++;
          return {
            success: true,
            status: "PROVIDER_ACCEPTED"
          };
        }
      });

    const worker = createRegistrationAutoApprovalWorker({
      pool,
      reviewAndDeliver: coordinator.reviewAndDeliver
    });

    const result = await worker.runOnce();

    assert.equal(result.approved, 0);
    assert.equal(result.failed, 1);
    assert.equal(deliveries, 0);
  }
);

test(
  "legacy review mode remains available",
  async () => {
    const pool = fakePool();
    let reviews = 0;

    const worker = createRegistrationAutoApprovalWorker({
      pool,

      review: async () => {
        reviews++;
        return {
          success: true,
          status: "APPROVED"
        };
      }
    });

    const result = await worker.runOnce();

    assert.equal(result.approved, 1);
    assert.equal(reviews, 1);
  }
);

test(
  "invalid coordinator fails closed",
  () => {
    assert.throws(
      () => createRegistrationAutoApprovalWorker({
        pool: fakePool(),
        reviewAndDeliver: true
      }),
      /APPROVAL_WELCOME_COORDINATOR_INVALID/
    );
  }
);