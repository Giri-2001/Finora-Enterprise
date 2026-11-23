"use strict";

/*
 * PAISARULE D507
 *
 * Internal, pure Welcome Recovery decision engine.
 *
 * No database queries.
 * No outgoing emails.
 * No token generation or rotation.
 * No HTTP endpoints.
 *
 * Token hashes are not recoverable plaintext tokens.
 * An unknown delivery outcome must not be retried
 * automatically using a newly issued invitation.
 */

const STATES = new Set([
  "NOT_SENT",
  "SENDING",
  "PROVIDER_ACCEPTED",
  "DELIVERY_FAILED",
  "DELIVERY_UNCERTAIN"
]);

function result(status, action, details) {
  return Object.freeze({
    status,
    action,
    automaticResendAllowed: false,
    automaticTokenRotationAllowed: false,
    ...details
  });
}

function decideOwnerWelcomeRecovery({
  approvalStatus,
  deliveryStatus,
  invitationExpired,
  invitationConsumed,
  invitationRevoked
} = {}) {
  if (
    typeof approvalStatus !== "string" ||
    !STATES.has(deliveryStatus) ||
    typeof invitationExpired !== "boolean" ||
    typeof invitationConsumed !== "boolean" ||
    typeof invitationRevoked !== "boolean"
  ) {
    return result(
      "INVALID_RECOVERY_STATE",
      "BLOCK_AND_INVESTIGATE",
      { requiresOperatorReview: true }
    );
  }

  if (approvalStatus !== "APPROVED") {
    return result(
      "APPROVAL_NOT_CONFIRMED",
      "DO_NOT_DELIVER",
      { requiresOperatorReview: false }
    );
  }

  if (invitationConsumed) {
    return result(
      "INVITATION_CONSUMED",
      "NO_DELIVERY_REQUIRED",
      { requiresOperatorReview: false }
    );
  }

  if (invitationRevoked) {
    return result(
      "INVITATION_REVOKED",
      "BLOCK_AND_INVESTIGATE",
      { requiresOperatorReview: true }
    );
  }

  if (invitationExpired) {
    return result(
      "INVITATION_EXPIRED",
      "SECURE_REISSUANCE_REQUIRED",
      { requiresOperatorReview: true }
    );
  }

  switch (deliveryStatus) {
    case "PROVIDER_ACCEPTED":
      return result(
        "PROVIDER_ACCEPTED",
        "NO_AUTOMATIC_RESEND",
        { requiresOperatorReview: false }
      );

    case "SENDING":
      return result(
        "DELIVERY_OUTCOME_UNKNOWN",
        "RECONCILE_PROVIDER_RECEIPT",
        { requiresOperatorReview: true }
      );

    case "DELIVERY_UNCERTAIN":
      return result(
        "DELIVERY_OUTCOME_UNKNOWN",
        "RECONCILE_PROVIDER_RECEIPT",
        { requiresOperatorReview: true }
      );

    case "DELIVERY_FAILED":
      return result(
        "DELIVERY_FAILED",
        "SECURE_RECOVERY_REQUIRED",
        { requiresOperatorReview: true }
      );

    case "NOT_SENT":
      return result(
        "INVITATION_TOKEN_NOT_RECOVERABLE",
        "SECURE_RECOVERY_REQUIRED",
        { requiresOperatorReview: true }
      );

    default:
      return result(
        "INVALID_RECOVERY_STATE",
        "BLOCK_AND_INVESTIGATE",
        { requiresOperatorReview: true }
      );
  }
}

module.exports = Object.freeze({
  decideOwnerWelcomeRecovery
});