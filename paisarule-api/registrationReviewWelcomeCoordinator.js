"use strict";

/*
 * PAISARULE D504
 * Trusted internal approval/welcome coordinator.
 *
 * No HTTP endpoint.
 * No database connection is created here.
 * No production activation.
 *
 * Approval is completed by the injected review repository.
 * Welcome is attempted ONLY after confirmed approval.
 *
 * This is not a durable retry worker. Pending welcome
 * deliveries require separate persistent recovery.
 */

function createRegistrationReviewWelcomeCoordinator({
  review,
  deliverWelcome,
  pool
} = {}) {
  if (
    typeof review !== "function" ||
    typeof deliverWelcome !== "function" ||
    !pool
  ) {
    throw new Error("TRUSTED_COORDINATOR_DEPENDENCIES_REQUIRED");
  }

  async function reviewAndDeliver({
    authorized,
    registrationIntentId,
    decision,
    reviewerId,
    reason
  } = {}) {
    if (authorized !== true) {
      return Object.freeze({
        success: false,
        status: "UNAUTHORIZED"
      });
    }

    if (
      typeof registrationIntentId !== "string" ||
      typeof reviewerId !== "string" ||
      (decision !== "APPROVED" && decision !== "REJECTED")
    ) {
      return Object.freeze({
        success: false,
        status: "INVALID_REVIEW_REQUEST"
      });
    }

    /*
     * Delegate transaction, isolation, row locking,
     * status changes and idempotency to the repository.
     * Never implement a second approval write here.
     */
    const outcome = await review({
      pool,
      authorized: true,
      registrationIntentId,
      decision,
      reviewerId,
      reason
    });

    if (
      !outcome ||
      outcome.success !== true ||
      outcome.status !== decision
    ) {
      return Object.freeze({
        success: false,
        status: "REVIEW_NOT_CONFIRMED",
        reviewStatus:
          outcome && typeof outcome.status === "string"
            ? outcome.status
            : "UNKNOWN"
      });
    }

    if (decision === "REJECTED") {
      return Object.freeze({
        success: true,
        status: "REJECTED",
        welcomeStatus: "NOT_APPLICABLE"
      });
    }

    /*
     * Approval is already committed.
     * An email failure must never be represented
     * as an approval rollback or a new review.
     */
    let delivery;

    try {
      delivery = await deliverWelcome({
        authorized: true,
        registrationIntentId
      });
    } catch {
      return Object.freeze({
        success: true,
        status: "APPROVED",
        welcomeStatus: "DELIVERY_REQUIRES_RECOVERY"
      });
    }

    if (
      delivery &&
      delivery.success === true &&
      delivery.status === "PROVIDER_ACCEPTED"
    ) {
      return Object.freeze({
        success: true,
        status: "APPROVED",
        welcomeStatus: "PROVIDER_ACCEPTED"
      });
    }

    return Object.freeze({
      success: true,
      status: "APPROVED",
      welcomeStatus:
        delivery && typeof delivery.status === "string"
          ? delivery.status
          : "DELIVERY_REQUIRES_RECOVERY"
    });
  }

  return Object.freeze({ reviewAndDeliver });
}

module.exports = Object.freeze({
  createRegistrationReviewWelcomeCoordinator
});