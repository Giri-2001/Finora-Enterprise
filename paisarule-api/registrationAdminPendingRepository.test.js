"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  listPendingRegistrationApplications
} = require("./registrationAdminPendingRepository");

test("rejects unauthorized callers without DB access", async () => {
  let queries = 0;

  const client = {
    query: async () => {
      queries++;
      return { rows: [] };
    }
  };

  await assert.rejects(
    listPendingRegistrationApplications({
      client,
      authorized: false
    }),
    /ADMIN_AUTHORIZATION_REQUIRED/
  );

  assert.equal(queries, 0);
});

test("lists PENDING applications with countdown", async () => {
  let queryText = "";
  let params = null;

  const client = {
    query: async (sql, values) => {
      queryText = sql;
      params = values;

      return {
        rows: [{
          registration_intent_id: "intent-test",
          business_id: "business-test",
          branch_id: "branch-test",
          owner_email: "test@gmail.com",
          approval_status: "PENDING",
          submitted_at: new Date("2026-11-20T08:00:00Z"),
          review_due_at: new Date("2026-11-21T08:00:00Z"),
          database_now: new Date("2026-11-20T10:00:00Z"),
          business_name: "Test Business",
          branch_area: "Test Branch",
          owner_name: "Test Owner",
          whatsapp: "9000000000",
          username: "testowner"
        }]
      };
    }
  };

  const result = await listPendingRegistrationApplications({
    client,
    authorized: true,
    limit: 25
  });

  assert.deepEqual(params, [25]);
  assert.match(queryText, /approval_status = 'PENDING'/);
  assert.equal(result.length, 1);
  assert.equal(result[0].remainingSeconds, 79200);
  assert.equal(result[0].loginReadiness, "AWAITING_APPROVAL");
  assert.equal(result[0].autoApprovalDue, false);
});

test("overdue application is due, not automatically approved", async () => {
  const client = {
    query: async () => ({
      rows: [{
        registration_intent_id: "intent-test",
        submitted_at: "2026-11-19T08:00:00Z",
        review_due_at: "2026-11-20T08:00:00Z",
        database_now: "2026-11-20T09:00:00Z"
      }]
    })
  };

  const result = await listPendingRegistrationApplications({
    client,
    authorized: true
  });

  assert.equal(result[0].remainingSeconds, 0);
  assert.equal(result[0].autoApprovalDue, true);
  assert.equal(result[0].approvalStatus, "PENDING");
});

test("rejects unsafe limits", async () => {
  await assert.rejects(
    listPendingRegistrationApplications({
      client: { query: async () => ({ rows: [] }) },
      authorized: true,
      limit: 1000
    }),
    /INVALID_PAGE_LIMIT/
  );
});