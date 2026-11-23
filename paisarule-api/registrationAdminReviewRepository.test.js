"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  reviewRegistrationApplication
} = require("./registrationAdminReviewRepository");

const ID = "123e4567-e89b-42d3-a456-426614174000";

function fixture(status = "PENDING", failUpdate = false, identityOverride = {}) {
  const calls = [];
  const identityCalls = [];
  let released = false;

  const client = {
    async query(sql, params) {
      if (
        typeof sql === "string" &&
        sql.includes("current_database() AS database_name")
      ) {
        identityCalls.push(sql);

        const path = require("node:path");

        return {
          rows: [{
            database_name: "paisarule_registration_schema_test",
            database_role: "paisarule_schema_admin",
            server_address: "127.0.0.1",
            server_port: 55438,
            data_directory: path.win32.join(
              process.env.LOCALAPPDATA,
              "PAISARULE-PG17-ISOLATED-TEST",
              "schema-validation-data"
            ),
            transaction_read_only: "off",
            ...identityOverride
          }]
        };
      }

      calls.push({ sql, params });

      if (sql.includes("FOR UPDATE")) {
        return {
          rows: status === "NOT_FOUND"
            ? []
            : [{
                registration_intent_id: ID,
                approval_status: status
              }]
        };
      }

      if (sql.includes("UPDATE paisarule_registration_applications")) {
        if (failUpdate) {
          throw new Error("SIMULATED_UPDATE_FAILURE");
        }

        return {
          rows: [{
            registration_intent_id: ID,
            approval_status: params[1],
            reviewed_at: new Date("2026-11-20T10:00:00Z"),
            reviewed_by: params[2]
          }]
        };
      }

      return { rows: [] };
    },
    release() {
      released = true;
    }
  };

  return {
    calls,
    pool: { async connect() { return client; } },
    get released() { return released; },
    get identityCalls() { return identityCalls; }
  };
}

const request = {
  authorized: true,
  registrationIntentId: ID,
  reviewerId: "PAISARULE_LOCAL_ADMIN"
};

test("unauthorized caller rejected before DB access", async () => {
  let connected = false;
  await assert.rejects(
    reviewRegistrationApplication({
      ...request,
      authorized: false,
      decision: "APPROVED",
      pool: {
        async connect() { connected = true; }
      }
    }),
    /ADMIN_AUTHORIZATION_REQUIRED/
  );
  assert.equal(connected, false);
});

test("approval performs one locked transaction", async () => {
  const f = fixture();
  const result = await reviewRegistrationApplication({
    ...request,
    pool: f.pool,
    decision: "APPROVED"
  });

  assert.equal(result.status, "APPROVED");
  assert.equal(f.calls[0].sql, "BEGIN");
  assert.match(f.calls[1].sql, /FOR UPDATE/);
  assert.match(f.calls[2].sql, /approval_status = 'PENDING'/);
  assert.equal(f.calls[2].params[3], null);
  assert.equal(f.calls[3].sql, "COMMIT");
  assert.equal(f.released, true);
});

test("rejection requires reason and saves it", async () => {
  const f = fixture();
  const result = await reviewRegistrationApplication({
    ...request,
    pool: f.pool,
    decision: "REJECTED",
    reason: "Incomplete business information"
  });

  assert.equal(result.status, "REJECTED");
  assert.equal(
    f.calls[2].params[3],
    "Incomplete business information"
  );
});

test("missing rejection reason never connects", async () => {
  let connected = false;

  await assert.rejects(
    reviewRegistrationApplication({
      ...request,
      decision: "REJECTED",
      reason: "short",
      pool: {
        async connect() { connected = true; }
      }
    }),
    /REJECTION_REASON_REQUIRED/
  );

  assert.equal(connected, false);
});

test("previously reviewed application never updates", async () => {
  const f = fixture("APPROVED");

  const result = await reviewRegistrationApplication({
    ...request,
    pool: f.pool,
    decision: "REJECTED",
    reason: "Incomplete business information"
  });

  assert.equal(result.status, "ALREADY_REVIEWED");
  assert.equal(f.calls[2].sql, "ROLLBACK");
  assert.equal(f.calls.length, 3);
  assert.equal(f.released, true);
});

test("unknown application never updates", async () => {
  const f = fixture("NOT_FOUND");

  const result = await reviewRegistrationApplication({
    ...request,
    pool: f.pool,
    decision: "APPROVED"
  });

  assert.equal(result.status, "NOT_FOUND");
  assert.equal(f.calls[2].sql, "ROLLBACK");
  assert.equal(f.released, true);
});

test("database error rolls back and releases", async () => {
  const f = fixture("PENDING", true);

  await assert.rejects(
    reviewRegistrationApplication({
      ...request,
      pool: f.pool,
      decision: "APPROVED"
    }),
    /SIMULATED_UPDATE_FAILURE/
  );

  assert.equal(f.calls[f.calls.length - 1].sql, "ROLLBACK");
  assert.equal(f.released, true);
});

test("invalid decision and ID rejected before DB", async () => {
  const f = fixture();

  await assert.rejects(
    reviewRegistrationApplication({
      ...request,
      pool: f.pool,
      decision: "PENDING"
    }),
    /INVALID_REVIEW_DECISION/
  );

  await assert.rejects(
    reviewRegistrationApplication({
      ...request,
      pool: f.pool,
      registrationIntentId: "invalid",
      decision: "APPROVED"
    }),
    /INVALID_REGISTRATION_INTENT_ID/
  );

  assert.equal(f.calls.length, 0);
});

test("J4-01 identity checked before row lock and update", async () => {
  const f = fixture();

  const result = await reviewRegistrationApplication({
    ...request,
    pool: f.pool,
    decision: "APPROVED"
  });

  assert.equal(result.success, true);
  assert.equal(f.identityCalls.length, 1);
  assert.match(f.identityCalls[0], /current_database/);
  assert.match(f.identityCalls[0], /data_directory/);
  assert.deepEqual(
    f.calls.map((entry) => {
      if (entry.sql === "BEGIN") return "BEGIN";
      if (entry.sql.includes("FOR UPDATE")) return "LOCK";
      if (entry.sql.includes("UPDATE paisarule")) return "UPDATE";
      return entry.sql;
    }),
    ["BEGIN", "LOCK", "UPDATE", "COMMIT"]
  );
  assert.equal(f.released, true);
});

test("J4-02 incorrect database rolls back before row lock", async () => {
  const f = fixture("PENDING", false, {
    database_name: "paisarule_production"
  });

  await assert.rejects(
    reviewRegistrationApplication({
      ...request,
      pool: f.pool,
      decision: "APPROVED"
    }),
    /ISOLATED_REVIEW_DATABASE_REQUIRED/
  );

  assert.equal(f.identityCalls.length, 1);
  assert.deepEqual(
    f.calls.map((entry) => entry.sql),
    ["BEGIN", "ROLLBACK"]
  );
  assert.equal(f.released, true);
});

test("J4-03 incorrect database rejects rejection too", async () => {
  const f = fixture("PENDING", false, {
    server_port: 5432
  });

  await assert.rejects(
    reviewRegistrationApplication({
      ...request,
      pool: f.pool,
      decision: "REJECTED",
      reason: "Business information incomplete"
    }),
    /ISOLATED_REVIEW_DATABASE_REQUIRED/
  );

  assert.equal(f.identityCalls.length, 1);
  assert.deepEqual(
    f.calls.map((entry) => entry.sql),
    ["BEGIN", "ROLLBACK"]
  );
  assert.equal(f.released, true);
});

test("J4-04 read-only transaction fails before locking", async () => {
  const f = fixture("PENDING", false, {
    transaction_read_only: "on"
  });

  await assert.rejects(
    reviewRegistrationApplication({
      ...request,
      pool: f.pool,
      decision: "APPROVED"
    }),
    /ISOLATED_REVIEW_DATABASE_REQUIRED/
  );

  assert.equal(f.identityCalls.length, 1);
  assert.deepEqual(
    f.calls.map((entry) => entry.sql),
    ["BEGIN", "ROLLBACK"]
  );
  assert.equal(f.released, true);
});