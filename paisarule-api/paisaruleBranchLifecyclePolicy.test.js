"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  subscriptionStatus,
  evaluateBranchAccess,
  planBranchTransition
} = require("./paisaruleBranchLifecyclePolicy");

const NOW = "2026-11-18T12:00:00Z";
const FUTURE = "2026-12-18T12:00:00Z";

function access(overrides = {}) {
  return evaluateBranchAccess({
    branchStatus: "ACTIVE",
    subscriptionExpiresAt: FUTURE,
    nowIso: NOW,
    ...overrides
  });
}

function transition(overrides = {}) {
  return planBranchTransition({
    adminAuthorized: true,
    adminPermission: "branch.manage",
    currentStatus: "ACTIVE",
    command: "BLOCK",
    reason: "Administrative security review",
    nowIso: NOW,
    ...overrides
  });
}

test("01 active branch authorized", () => {
  assert.equal(access().allowed, true);
});

test("02 blocked branch denied", () => {
  assert.equal(
    access({ branchStatus: "BLOCKED" }).reason,
    "BRANCH_BLOCKED"
  );
});

test("03 maintenance branch denied", () => {
  assert.equal(
    access({ branchStatus: "MAINTENANCE" }).reason,
    "BRANCH_MAINTENANCE"
  );
});

test("04 expired plan denied", () => {
  assert.equal(
    access({ subscriptionExpiresAt: NOW }).reason,
    "SUBSCRIPTION_EXPIRED"
  );
});

test("05 expiring soon allowed", () => {
  const result = access({
    subscriptionExpiresAt: "2026-11-20T12:00:00Z"
  });

  assert.equal(result.allowed, true);
  assert.equal(result.subscriptionStatus, "EXPIRING_SOON");
});

test("06 invalid subscription fails closed", () => {
  for (const expiry of [null, "", "invalid"]) {
    assert.equal(
      access({ subscriptionExpiresAt: expiry }).allowed,
      false
    );
  }
});

test("07 unknown branch status denied", () => {
  assert.equal(
    access({ branchStatus: "UNKNOWN" }).allowed,
    false
  );
});

test("08 admin authorization required", () => {
  assert.equal(
    transition({ adminAuthorized: false }).reason,
    "ADMIN_NOT_AUTHORIZED"
  );
});

test("09 block transition valid", () => {
  const result = transition();

  assert.equal(result.allowed, true);
  assert.equal(result.to, "BLOCKED");
  assert.equal(Object.isFrozen(result), true);
});

test("10 future maintenance permitted", () => {
  const result = transition({
    command: "START_MAINTENANCE",
    maintenanceUntil: FUTURE
  });

  assert.equal(result.allowed, true);
  assert.equal(result.to, "MAINTENANCE");
});

test("11 past maintenance rejected", () => {
  assert.equal(
    transition({
      command: "START_MAINTENANCE",
      maintenanceUntil: "2026-11-17T12:00:00Z"
    }).allowed,
    false
  );
});

test("12 blocked branch reactivation permitted", () => {
  const result = transition({
    currentStatus: "BLOCKED",
    command: "REACTIVATE"
  });

  assert.equal(result.allowed, true);
  assert.equal(result.to, "ACTIVE");
});

test("13 short administrative reason rejected", () => {
  assert.equal(
    transition({ reason: "ok" }).allowed,
    false
  );
});

test("14 reactivation does not renew subscription", () => {
  const result = transition({
    currentStatus: "BLOCKED",
    command: "REACTIVATE"
  });

  assert.equal(result.allowed, true);

  assert.equal(
    access({
      branchStatus: result.to,
      subscriptionExpiresAt: NOW
    }).reason,
    "SUBSCRIPTION_EXPIRED"
  );
});