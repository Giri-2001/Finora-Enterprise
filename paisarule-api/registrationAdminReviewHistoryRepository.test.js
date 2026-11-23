"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  listRegistrationReviewHistory
} = require("./registrationAdminReviewHistoryRepository");

const ID = "123e4567-e89b-42d3-a456-426614174000";

function row(status, extras = {}) {
  return {
    registration_intent_id: ID,
    business_name: "Test Business 1",
    branch_area: "Test Branch 1",
    approval_status: status,
    submitted_at: new Date("2026-11-20T08:49:27.559Z"),
    review_due_at: new Date("2026-11-21T08:49:27.559Z"),
    reviewed_at:
      status === "PENDING"
        ? null
        : new Date("2026-11-20T12:00:00Z"),
    reviewed_by:
      status === "PENDING"
        ? null
        : "PAISARULE_LOCAL_ADMIN",
    decline_reason:
      status === "REJECTED"
        ? "Incomplete business information"
        : null,
    ...extras
  };
}

function fixture(rows = [row("PENDING")], error = null) {
  const queries = [];
  let released = false;
  let connected = false;

  const pool = {
    async connect() {
      connected = true;
      return {
        async query(sql, params) {
          queries.push({ sql, params });

          if (error) {
            throw error;
          }

          return { rows };
        },
        release() {
          released = true;
        }
      };
    }
  };

  return {
    pool,
    queries,
    get released() { return released; },
    get connected() { return connected; }
  };
}

test("01 unauthorized request cannot connect", async () => {
  const f = fixture();

  await assert.rejects(
    listRegistrationReviewHistory({
      pool: f.pool,
      authorized: false
    }),
    /ADMIN_AUTHORIZATION_REQUIRED/
  );

  assert.equal(f.connected, false);
});

test("02 ALL history uses a parameterized SELECT", async () => {
  const f = fixture([
    row("PENDING"),
    row("APPROVED"),
    row("REJECTED")
  ]);

  const result = await listRegistrationReviewHistory({
    pool: f.pool,
    authorized: true
  });

  assert.equal(result.count, 3);
  assert.equal(result.applications.length, 3);
  assert.equal(f.queries.length, 1);
  assert.match(f.queries[0].sql.trim(), /^SELECT/i);
  assert.match(f.queries[0].sql, /ORDER BY/);
  assert.doesNotMatch(
    f.queries[0].sql,
    /\b(UPDATE|DELETE|INSERT|TRUNCATE)\b/i
  );
  assert.deepEqual(f.queries[0].params, ["ALL", 100]);
  assert.equal(f.released, true);
});

test("03 status filter and limit are parameterized", async () => {
  const f = fixture([row("APPROVED")]);

  const result = await listRegistrationReviewHistory({
    pool: f.pool,
    authorized: true,
    status: "APPROVED",
    limit: 20
  });

  assert.equal(result.status, "APPROVED");
  assert.deepEqual(f.queries[0].params, ["APPROVED", 20]);
  assert.equal(result.applications[0].reviewedBy,
    "PAISARULE_LOCAL_ADMIN");
});

test("04 pending record has no review metadata", async () => {
  const f = fixture();

  const result = await listRegistrationReviewHistory({
    pool: f.pool,
    authorized: true
  });

  const item = result.applications[0];

  assert.equal(item.approvalStatus, "PENDING");
  assert.equal(item.reviewedAt, null);
  assert.equal(item.reviewedBy, null);
  assert.equal(item.declineReason, null);
  assert.equal(item.businessName, "Test Business 1");
});

test("05 rejected record includes reason", async () => {
  const f = fixture([row("REJECTED")]);

  const result = await listRegistrationReviewHistory({
    pool: f.pool,
    authorized: true,
    status: "REJECTED"
  });

  assert.equal(
    result.applications[0].declineReason,
    "Incomplete business information"
  );
  assert.equal(
    result.applications[0].reviewedAt,
    "2026-11-20T12:00:00.000Z"
  );
});

test("06 invalid filters denied before connection", async () => {
  const f = fixture();

  await assert.rejects(
    listRegistrationReviewHistory({
      pool: f.pool,
      authorized: true,
      status: "APPROVED' OR 1=1"
    }),
    /INVALID_HISTORY_STATUS/
  );

  await assert.rejects(
    listRegistrationReviewHistory({
      pool: f.pool,
      authorized: true,
      limit: 1000
    }),
    /INVALID_HISTORY_LIMIT/
  );

  assert.equal(f.connected, false);
});

test("07 query failure releases client", async () => {
  const f = fixture([], new Error("SIMULATED_DATABASE_FAILURE"));

  await assert.rejects(
    listRegistrationReviewHistory({
      pool: f.pool,
      authorized: true
    }),
    /SIMULATED_DATABASE_FAILURE/
  );

  assert.equal(f.released, true);
});

test("08 invalid history timestamp rejected", async () => {
  const f = fixture([
    row("APPROVED", { reviewed_at: "invalid-timestamp" })
  ]);

  await assert.rejects(
    listRegistrationReviewHistory({
      pool: f.pool,
      authorized: true
    }),
    /INVALID_HISTORY_TIMESTAMP/
  );

  assert.equal(f.released, true);
});

test("09 invalid record rejected", async () => {
  const f = fixture([
    row("APPROVED", { business_name: null })
  ]);

  await assert.rejects(
    listRegistrationReviewHistory({
      pool: f.pool,
      authorized: true
    }),
    /INVALID_HISTORY_RECORD/
  );

  assert.equal(f.released, true);
});

test("10 excessive result rows rejected", async () => {
  const f = fixture([
    row("PENDING"),
    row("APPROVED")
  ]);

  await assert.rejects(
    listRegistrationReviewHistory({
      pool: f.pool,
      authorized: true,
      limit: 1
    }),
    /INVALID_HISTORY_RESULT/
  );

  assert.equal(f.released, true);
});