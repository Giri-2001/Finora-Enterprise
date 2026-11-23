"use strict";

const LIMITS = Object.freeze({
  gmailHour: 5,
  gmailDay: 12,
  ipHour: 20,
  hourMs: 60 * 60 * 1000,
  dayMs: 24 * 60 * 60 * 1000
});

const DELIVERY = Object.freeze({
  PENDING: "PENDING",
  SENT: "SENT",
  FAILED: "FAILED"
});

function withinWindow(times, now, duration) {
  if (!Array.isArray(times) ||
      !Number.isSafeInteger(now) ||
      now < 0) {
    throw new Error("INVALID_RATE_LIMIT_INPUT");
  }

  return times.filter((time) => {
    if (!Number.isSafeInteger(time) ||
        time < 0 ||
        time > now) {
      throw new Error("INVALID_REQUEST_TIMESTAMP");
    }

    return time > now - duration;
  }).length;
}

/*
 * Call using timestamps obtained from PostgreSQL.
 * Counters must include committed issuance attempts.
 * This function does not persist anything by itself.
 */
function evaluateOtpRequest({
  gmailRequests,
  ipRequests,
  now
}) {
  const emailHour = withinWindow(
    gmailRequests, now, LIMITS.hourMs
  );

  const emailDay = withinWindow(
    gmailRequests, now, LIMITS.dayMs
  );

  const ipHour = withinWindow(
    ipRequests, now, LIMITS.hourMs
  );

  if (emailHour >= LIMITS.gmailHour) {
    return { allowed: false, reason: "GMAIL_HOURLY_LIMIT" };
  }

  if (emailDay >= LIMITS.gmailDay) {
    return { allowed: false, reason: "GMAIL_DAILY_LIMIT" };
  }

  if (ipHour >= LIMITS.ipHour) {
    return { allowed: false, reason: "IP_HOURLY_LIMIT" };
  }

  return { allowed: true, reason: "ALLOWED" };
}

/*
 * Email delivery must reference the exact challengeId.
 * An old provider response cannot mark a new OTP as sent.
 */
function updateDeliveryState({
  current,
  challengeId,
  responseChallengeId,
  succeeded
}) {
  if (!Object.values(DELIVERY).includes(current)) {
    throw new Error("INVALID_DELIVERY_STATE");
  }

  if (typeof challengeId !== "string" ||
      challengeId.length === 0 ||
      typeof responseChallengeId !== "string" ||
      responseChallengeId.length === 0 ||
      challengeId !== responseChallengeId) {
    return { status: "STALE_DELIVERY_RESPONSE" };
  }

  if (current !== DELIVERY.PENDING) {
    return { status: "ALREADY_FINALIZED" };
  }

  return {
    status: succeeded === true
      ? DELIVERY.SENT
      : DELIVERY.FAILED
  };
}

/*
 * Do not expose OTP, provider credentials, hashes,
 * Gmail address, or internal provider errors.
 * Actual HTTP handling must enforce this policy.
 */
function publicDeliveryResult(status) {
  if (status === DELIVERY.SENT) {
    return {
      success: true,
      status: "OTP_SENT",
      expiresInSeconds: 600
    };
  }

  if (status === DELIVERY.FAILED) {
    return {
      success: false,
      status: "DELIVERY_UNAVAILABLE"
    };
  }

  return {
    success: false,
    status: "REQUEST_PROCESSING"
  };
}

module.exports = {
  LIMITS,
  DELIVERY,
  evaluateOtpRequest,
  updateDeliveryState,
  publicDeliveryResult
};