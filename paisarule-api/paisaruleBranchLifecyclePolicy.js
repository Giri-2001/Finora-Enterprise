"use strict";

const STATES = Object.freeze({
  ACTIVE: "ACTIVE",
  BLOCKED: "BLOCKED",
  MAINTENANCE: "MAINTENANCE"
});

const COMMANDS = Object.freeze([
  "BLOCK",
  "START_MAINTENANCE",
  "REACTIVATE"
]);

const DAY_MS = 86400000;

function validTime(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)
  ) return null;

  const parsed = Date.parse(value);

  if (!Number.isFinite(parsed)) return null;

  const canonical = new Date(parsed).toISOString();

  const supplied = value.includes(".")
    ? value
    : value.replace("Z", ".000Z");

  const normalized = supplied.replace(
    /\.(\d{1,2})Z$/,
    (_, digits) => "." + digits.padEnd(3, "0") + "Z"
  );

  return normalized === canonical ? parsed : null;
}

function subscriptionStatus(expiresAt, nowIso) {
  const expires = validTime(expiresAt);
  const now = validTime(nowIso);

  if (expires === null || now === null) {
    return "UNVERIFIED";
  }

  if (expires <= now) return "EXPIRED";

  return expires - now <= 7 * DAY_MS
    ? "EXPIRING_SOON"
    : "ACTIVE";
}

function deny(reason) {
  return Object.freeze({ allowed: false, reason });
}

function evaluateBranchAccess(input) {
  if (!input || typeof input !== "object") {
    return deny("BRANCH_AUTHORITY_UNAVAILABLE");
  }

  if (!Object.values(STATES).includes(input.branchStatus)) {
    return deny("UNKNOWN_BRANCH_STATUS");
  }

  if (input.branchStatus === STATES.BLOCKED) {
    return deny("BRANCH_BLOCKED");
  }

  if (input.branchStatus === STATES.MAINTENANCE) {
    return deny("BRANCH_MAINTENANCE");
  }

  const status = subscriptionStatus(
    input.subscriptionExpiresAt,
    input.nowIso
  );

  if (status === "UNVERIFIED") {
    return deny("SUBSCRIPTION_UNVERIFIED");
  }

  if (status === "EXPIRED") {
    return deny("SUBSCRIPTION_EXPIRED");
  }

  return Object.freeze({
    allowed: true,
    reason: "AUTHORIZED",
    subscriptionStatus: status
  });
}

function planBranchTransition(input) {
  if (
    !input ||
    input.adminAuthorized !== true ||
    input.adminPermission !== "branch.manage"
  ) {
    return deny("ADMIN_NOT_AUTHORIZED");
  }

  if (!Object.values(STATES).includes(input.currentStatus)) {
    return deny("UNKNOWN_CURRENT_STATUS");
  }

  if (!COMMANDS.includes(input.command)) {
    return deny("UNKNOWN_COMMAND");
  }

  if (
    typeof input.reason !== "string" ||
    input.reason.trim().length < 15 ||
    input.reason.trim().length > 500
  ) {
    return deny("ADMIN_REASON_REQUIRED");
  }

  let nextStatus;
  let maintenanceUntil = null;

  if (input.command === "BLOCK") {
    nextStatus = STATES.BLOCKED;
  } else if (input.command === "START_MAINTENANCE") {
    if (input.currentStatus !== STATES.ACTIVE) {
      return deny("MAINTENANCE_REQUIRES_ACTIVE");
    }

    const now = validTime(input.nowIso);
    const until = validTime(input.maintenanceUntil);

    if (now === null || until === null || until <= now) {
      return deny("INVALID_MAINTENANCE_PERIOD");
    }

    nextStatus = STATES.MAINTENANCE;
    maintenanceUntil = input.maintenanceUntil;
  } else {
    if (input.currentStatus === STATES.ACTIVE) {
      return deny("BRANCH_ALREADY_ACTIVE");
    }

    nextStatus = STATES.ACTIVE;
  }

  if (nextStatus === input.currentStatus) {
    return deny("NO_STATUS_CHANGE");
  }

  // Proposal only. No database operation occurs here.
  // Server must independently authorize, persist,
  // enforce and audit each transition.
  return Object.freeze({
    allowed: true,
    from: input.currentStatus,
    to: nextStatus,
    command: input.command,
    reason: input.reason.trim(),
    maintenanceUntil
  });
}

module.exports = Object.freeze({
  STATES,
  subscriptionStatus,
  evaluateBranchAccess,
  planBranchTransition
});