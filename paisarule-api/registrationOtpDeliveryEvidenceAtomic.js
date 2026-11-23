"use strict";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/*
 * INTERNAL SERVICE ONLY. NOT AN HTTP ENDPOINT.
 *
 * Must only be called by a trusted server-side delivery
 * orchestrator after evaluating an authenticated provider
 * response or trusted provider webhook.
 *
 * "SENT" means provider acceptance evidence, NOT
 * proof that the email reached the recipient's inbox.
 *
 * A late response for an old request or challenge
 * cannot finalize a newer challenge.
 *
 * The UPDATE is one atomic PostgreSQL statement.
 * It does not own BEGIN, COMMIT or ROLLBACK.
 *
 * Never accept a desired delivery status directly
 * from untrusted client HTTP or registration JSON.
 */

const UPDATE_SQL = `
UPDATE paisarule_otp_request_events AS delivery
SET delivery_status = $4,
    delivery_updated_at = NOW(),
    provider_message_id = $5
WHERE delivery.request_id = $2
  AND delivery.challenge_id = $3
  AND delivery.delivery_status = 'RESERVED'
  AND EXISTS (
    SELECT 1
    FROM paisarule_registration_otp AS otp
    WHERE otp.registration_intent_id = $1
      AND otp.request_id = delivery.request_id
      AND otp.challenge_id = delivery.challenge_id
      AND otp.revoked_at IS NULL
      AND otp.consumed_at IS NULL
      AND otp.verified_at IS NULL
      AND otp.expires_at > clock_timestamp()
  )
RETURNING delivery.request_id,
          delivery.challenge_id,
          delivery.delivery_status`;

function validUuid(value) {
  return typeof value === "string" &&
    UUID.test(value);
}

async function finalizeRegistrationOtpDelivery({
  client,
  registrationIntentId,
  requestId,
  challengeId,
  outcome,
  providerMessageId = null
} = {}) {
  if (!client || typeof client.query !== "function") {
    throw new TypeError("INVALID_DB_CLIENT");
  }

  if (!validUuid(registrationIntentId) ||
      !validUuid(requestId) ||
      !validUuid(challengeId)) {
    return Object.freeze({
      status: "INVALID_REQUEST"
    });
  }

  if (outcome !== "SENT" && outcome !== "FAILED") {
    return Object.freeze({
      status: "INVALID_DELIVERY_OUTCOME"
    });
  }

  // Provider acceptance needs a non-empty provider
  // receipt identifier. FAILED never carries one.
  if (outcome === "SENT" &&
      (typeof providerMessageId !== "string" ||
       providerMessageId.trim().length < 1 ||
       providerMessageId.length > 256 ||
       /[\r\n\x00-\x1f]/.test(providerMessageId))) {
    return Object.freeze({
      status: "INVALID_PROVIDER_EVIDENCE"
    });
  }

  if (outcome === "FAILED" &&
      providerMessageId !== null) {
    return Object.freeze({
      status: "INVALID_PROVIDER_EVIDENCE"
    });
  }

  const params = [
    registrationIntentId.toLowerCase(),
    requestId.toLowerCase(),
    challengeId.toLowerCase(),
    outcome,
    outcome === "SENT" ? providerMessageId : null
  ];

  const result = await client.query(UPDATE_SQL, params);

  if (!result ||
      !Number.isInteger(result.rowCount) ||
      !Array.isArray(result.rows)) {
    throw new Error("DELIVERY_UPDATE_INVALID_RESULT");
  }

  if (result.rowCount === 0 &&
      result.rows.length === 0) {
    return Object.freeze({
      status: "STALE_OR_FINALIZED"
    });
  }

  if (result.rowCount !== 1 ||
      result.rows.length !== 1 ||
      result.rows[0].request_id !== params[1] ||
      result.rows[0].challenge_id !== params[2] ||
      result.rows[0].delivery_status !== outcome) {
    throw new Error("DELIVERY_UPDATE_CONFLICT");
  }

  return Object.freeze({
    status: "FINALIZED",
    deliveryStatus: outcome
  });
}

module.exports = Object.freeze({
  finalizeRegistrationOtpDelivery
});