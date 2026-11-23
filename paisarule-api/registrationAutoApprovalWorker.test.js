"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationAutoApprovalWorker
} = require("./registrationAutoApprovalWorker");

const ID = "11111111-1111-4111-8111-111111111111";

test("D449-01 rejects missing database pool", () => {
  assert.throws(
    () => createRegistrationAutoApprovalWorker(),
    /DATABASE_POOL_REQUIRED/
  );
});

test("D449-02 rejects invalid batch size", () => {
  assert.throws(
    () => createRegistrationAutoApprovalWorker({
      pool: { query: async () => ({ rows: [] }) },
      batchSize: 0
    }),
    /INVALID_BATCH_SIZE/
  );
});

test("D449-03 selects only pending applications due after 24h", async () => {
  let sqlText = "";
  let params = [];

  const pool = {
    query: async (sql, values) => {
      sqlText = sql;
      params = values;
      return { rows: [] };
    }
  };

  const worker = createRegistrationAutoApprovalWorker({
    pool,
    batchSize: 12
  });

  const result = await worker.runOnce();

  assert.equal(result.status, "COMPLETED");
  assert.equal(result.approved, 0);
  assert.match(sqlText, /approval_status = 'PENDING'/);
  assert.match(sqlText, /INTERVAL '24 hours'/);
  assert.match(sqlText, /submitted_at IS NOT NULL/);
  assert.match(sqlText, /CURRENT_TIMESTAMP/);
  assert.deepEqual(params, [12]);
});

test("D449-04 uses existing trusted review transaction", async () => {
  let received = null;

  const pool = {
    query: async () => ({
      rows: [{ registration_intent_id: ID }]
    })
  };

  const worker = createRegistrationAutoApprovalWorker({
    pool,
    review: async (args) => {
      received = args;
      return {
        success: true,
        status: "APPROVED"
      };
    }
  });

  const result = await worker.runOnce();

  assert.equal(result.approved, 1);
  assert.equal(received.pool, pool);
  assert.equal(received.authorized, true);
  assert.equal(received.registrationIntentId, ID);
  assert.equal(received.decision, "APPROVED");
  assert.equal(received.reviewerId, "system:auto-approval");
});

test("D449-05 manual decision wins without duplicate review", async () => {
  const pool = {
    query: async () => ({
      rows: [{ registration_intent_id: ID }]
    })
  };

  const worker = createRegistrationAutoApprovalWorker({
    pool,
    review: async () => ({
      success: false,
      status: "ALREADY_REVIEWED"
    })
  });

  const result = await worker.runOnce();

  assert.equal(result.approved, 0);
  assert.equal(result.skipped, 1);
  assert.equal(result.failed, 0);
});

test("D449-06 one failure does not block other applications", async () => {
  let attempts = 0;

  const pool = {
    query: async () => ({
      rows: [
        { registration_intent_id: ID },
        {
          registration_intent_id:
            "22222222-2222-4222-8222-222222222222"
        }
      ]
    })
  };

  const worker = createRegistrationAutoApprovalWorker({
    pool,
    review: async () => {
      attempts += 1;

      if (attempts === 1) {
        throw new Error("TEST_FAILURE");
      }

      return {
        success: true,
        status: "APPROVED"
      };
    }
  });

  const result = await worker.runOnce();

  assert.equal(result.status, "PARTIAL_FAILURE");
  assert.equal(result.approved, 1);
  assert.equal(result.failed, 1);
  assert.equal(attempts, 2);
});

test("D449-07 prevents concurrent worker runs", async () => {
  let releaseQuery;

  const blocker = new Promise((resolve) => {
    releaseQuery = resolve;
  });

  const pool = {
    query: async () => {
      await blocker;
      return { rows: [] };
    }
  };

  const worker = createRegistrationAutoApprovalWorker({ pool });

  const first = worker.runOnce();
  const second = await worker.runOnce();

  assert.equal(second.status, "ALREADY_RUNNING");

  releaseQuery();

  const completed = await first;
  assert.equal(completed.status, "COMPLETED");
});

test("D449-08 database failure propagates for retry", async () => {
  const pool = {
    query: async () => {
      throw new Error("DATABASE_UNAVAILABLE");
    }
  };

  const worker = createRegistrationAutoApprovalWorker({ pool });

  await assert.rejects(
    worker.runOnce(),
    /DATABASE_UNAVAILABLE/
  );
});