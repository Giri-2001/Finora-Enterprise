"use strict";

// PAISARULE D449
// Internal trusted server component only.
// Never expose this function as a public HTTP endpoint.
// No scheduling or email sending in this module.

const {
  reviewRegistrationApplication
} = require("./registrationAdminReviewRepository");

const SYSTEM_REVIEWER = "system:auto-approval";

function createRegistrationAutoApprovalWorker({
  pool,
  review = reviewRegistrationApplication,
  reviewAndDeliver = null,
  onError = () => {},
  batchSize = 25
} = {}) {
  if (!pool || typeof pool.query !== "function") {
    throw new Error("DATABASE_POOL_REQUIRED");
  }

  if (typeof review !== "function") {
    throw new Error("APPROVAL_REVIEW_FUNCTION_REQUIRED");
  }

  if (
    reviewAndDeliver !== null &&
    typeof reviewAndDeliver !== "function"
  ) {
    throw new Error(
      "APPROVAL_WELCOME_COORDINATOR_INVALID"
    );
  }

  if (typeof onError !== "function") {
    throw new Error("ERROR_HANDLER_REQUIRED");
  }

  if (
    !Number.isInteger(batchSize) ||
    batchSize < 1 ||
    batchSize > 100
  ) {
    throw new Error("INVALID_BATCH_SIZE");
  }

  let running = false;

  async function runOnce() {
    if (running) {
      return Object.freeze({
        status: "ALREADY_RUNNING",
        inspected: 0,
        approved: 0,
        skipped: 0,
        failed: 0
      });
    }

    running = true;

    try {
      // Server-side database clock is authoritative.
      // Only applications pending for at least 24 hours
      // can enter the automatic review pipeline.
      const result = await pool.query(
        `SELECT registration_intent_id
         FROM paisarule_registration_applications
         WHERE approval_status = 'PENDING'
           AND submitted_at IS NOT NULL
           AND submitted_at <=
               CURRENT_TIMESTAMP - INTERVAL '24 hours'
         ORDER BY submitted_at ASC,
                  registration_intent_id ASC
         LIMIT $1`,
        [batchSize]
      );

      if (!result || !Array.isArray(result.rows)) {
        throw new Error("INVALID_PENDING_QUERY_RESULT");
      }

      let approved = 0;
      let skipped = 0;
      let failed = 0;

      for (const row of result.rows) {
        try {
          if (
            !row ||
            typeof row.registration_intent_id !== "string"
          ) {
            throw new Error("INVALID_REGISTRATION_ID");
          }

          // This is a trusted internal invocation, not
          // a substitute for Admin HTTP authentication.
          // The existing repository applies isolation,
          // transaction locking, and PENDING-only updates.
          // PAISARULE D505:
          // When configured by a trusted internal caller,
          // approval and welcome share one coordinator.
          // The existing isolated review path is preserved.
          const outcome =
            reviewAndDeliver === null
              ? await review({
                  pool,
                  authorized: true,
                  registrationIntentId:
                    row.registration_intent_id,
                  decision: "APPROVED",
                  reviewerId: SYSTEM_REVIEWER
                })
              : await reviewAndDeliver({
                  authorized: true,
                  registrationIntentId:
                    row.registration_intent_id,
                  decision: "APPROVED",
                  reviewerId: SYSTEM_REVIEWER
                });

          if (
            outcome &&
            outcome.success === true &&
            outcome.status === "APPROVED"
          ) {
            approved += 1;
          } else if (
            outcome &&
            (
              outcome.status === "ALREADY_REVIEWED" ||
              outcome.status === "NOT_FOUND"
            )
          ) {
            skipped += 1;
          } else {
            throw new Error("UNEXPECTED_REVIEW_OUTCOME");
          }
        } catch (error) {
          failed += 1;
          try {
            onError(error);
          } catch {
            // Logging failure must not interrupt other reviews.
          }
        }
      }

      return Object.freeze({
        status: failed === 0 ? "COMPLETED" : "PARTIAL_FAILURE",
        inspected: result.rows.length,
        approved,
        skipped,
        failed
      });
    } finally {
      running = false;
    }
  }

  return Object.freeze({ runOnce });
}

module.exports = Object.freeze({
  createRegistrationAutoApprovalWorker
});