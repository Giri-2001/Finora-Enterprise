"use strict";

const MODES = Object.freeze([
  "ACTIVE",
  "MAINTENANCE",
  "BLOCKED"
]);

function parseInstant(value) {

  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  ) {
    throw Error("INVALID_SUBSCRIBER_TIME");
  }

  const time = Date.parse(value);

  if (
    !Number.isFinite(time) ||
    new Date(time).toISOString() !== value
  ) {
    throw Error("INVALID_SUBSCRIBER_TIME");
  }

  return time;
}

function normalizePolicy(input) {

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    !MODES.includes(input.mode)
  ) {
    throw Error("INVALID_SUBSCRIBER_MODE");
  }

  if (input.mode === "ACTIVE") {

    if (
      input.startsAt !== null ||
      input.endsAt !== null
    ) {
      throw Error("ACTIVE_MODE_REQUIRES_EMPTY_WINDOW");
    }

    return Object.freeze({
      mode: "ACTIVE",
      startsAt: null,
      endsAt: null
    });
  }

  const start = parseInstant(input.startsAt);
  const end = parseInstant(input.endsAt);

  if (end <= start) {
    throw Error("INVALID_SUBSCRIBER_WINDOW");
  }

  return Object.freeze({
    mode: input.mode,
    startsAt: input.startsAt,
    endsAt: input.endsAt
  });
}

function allowed() {

  return Object.freeze({
    allowed: true,
    effectiveMode: "ACTIVE"
  });
}

function evaluateSubscriberAccess(record, serverNow) {

  const now = parseInstant(serverNow);

  // No override means ACTIVE for existing and new owners.
  if (record === null) {
    return allowed();
  }

  const policy = normalizePolicy(record);

  if (policy.mode === "ACTIVE") {
    return allowed();
  }

  const start = parseInstant(policy.startsAt);
  const end = parseInstant(policy.endsAt);

  // Restriction is effective only within [start, end).
  if (now < start || now >= end) {
    return allowed();
  }

  return Object.freeze({
    allowed: false,

    effectiveMode: policy.mode,

    status: policy.mode === "BLOCKED"
      ? "OWNER_ACCESS_BLOCKED"
      : "OWNER_ACCESS_MAINTENANCE",

    startsAt: policy.startsAt,

    endsAt: policy.endsAt
  });
}

module.exports = Object.freeze({
  MODES,
  normalizePolicy,
  evaluateSubscriberAccess
});