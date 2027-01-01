"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  normalizePolicy,
  evaluateSubscriberAccess: check
} = require("./paisaruleSubscriberAccessPolicy.T2.cjs");

// 01 Jan 2027, 05:00 AM to 06:30 AM IST.
const start = "2026-12-31T23:30:00.000Z";
const end = "2027-01-01T01:00:00.000Z";

const before = "2026-12-31T23:29:59.999Z";
const during = "2027-01-01T00:00:00.000Z";
const after = "2027-01-01T01:00:00.001Z";

const active = {
  mode: "ACTIVE",
  startsAt: null,
  endsAt: null
};

const maintenance = {
  mode: "MAINTENANCE",
  startsAt: start,
  endsAt: end
};

const blocked = {
  ...maintenance,
  mode: "BLOCKED"
};

test("Existing owner defaults to ACTIVE", () => {
  assert.equal(check(null, during).allowed, true);
});

test("New owner defaults to ACTIVE", () => {
  assert.equal(check(null, start).allowed, true);
});

test("Explicit ACTIVE permits login", () => {
  assert.equal(check(active, during).allowed, true);
});

test("Maintenance before start permits login", () => {
  assert.equal(check(maintenance, before).allowed, true);
});

test("Maintenance begins at exact start", () => {
  assert.equal(check(maintenance, start).allowed, false);
});

test("Maintenance denial contains exact time window", () => {
  assert.deepEqual(check(maintenance, during), {
    allowed: false,
    effectiveMode: "MAINTENANCE",
    status: "OWNER_ACCESS_MAINTENANCE",
    startsAt: start,
    endsAt: end
  });
});

test("Maintenance expires at exact end", () => {
  assert.equal(check(maintenance, end).allowed, true);
});

test("Expired maintenance permits login", () => {
  assert.equal(check(maintenance, after).allowed, true);
});

test("Scheduled block before start permits login", () => {
  assert.equal(check(blocked, before).allowed, true);
});

test("Blocked owner denied", () => {
  assert.equal(
    check(blocked, during).status,
    "OWNER_ACCESS_BLOCKED"
  );
});

test("Expired block permits login", () => {
  assert.equal(check(blocked, end).allowed, true);
});

test("Different independent owner policy remains Active", () => {
  const records = new Map([
    ["owner-A", blocked],
    ["owner-B", null]
  ]);

  assert.equal(
    check(records.get("owner-A"), during).allowed,
    false
  );

  assert.equal(
    check(records.get("owner-B"), during).allowed,
    true
  );
});

test("Admin can restore ACTIVE immediately", () => {
  assert.equal(check(active, during).allowed, true);
});

test("Invalid mode rejected", () => {
  assert.throws(() => normalizePolicy({
    ...maintenance,
    mode: "UNKNOWN"
  }));
});

test("Equal start and end rejected", () => {
  assert.throws(() => normalizePolicy({
    ...blocked,
    endsAt: start
  }));
});

test("Reverse interval rejected", () => {
  assert.throws(() => normalizePolicy({
    ...blocked,
    endsAt: before
  }));
});

test("Missing end date rejected", () => {
  assert.throws(() => normalizePolicy({
    ...blocked,
    endsAt: null
  }));
});

test("Invalid calendar date rejected", () => {
  assert.throws(() => normalizePolicy({
    ...blocked,
    startsAt: "2027-02-30T00:00:00.000Z"
  }));
});

test("ACTIVE with restriction dates rejected", () => {
  assert.throws(() => normalizePolicy({
    ...maintenance,
    mode: "ACTIVE"
  }));
});

test("Unverified server time rejected", () => {
  assert.throws(() => check(blocked, null));
});

test("Undefined database result cannot bypass policy", () => {
  assert.throws(() => check(undefined, during));
});

test("Exact IST maintenance window is 90 minutes", () => {
  assert.equal(
    Date.parse(end) - Date.parse(start),
    90 * 60 * 1000
  );
});