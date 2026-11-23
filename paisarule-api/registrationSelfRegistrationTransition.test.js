"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  transitionVerifiedSelfRegistration
} = require("./registrationSelfRegistrationTransition");

const registration = {
  registrationIntentId: "123e4567-e89b-42d3-a456-426614174000",
  businessId: "223e4567-e89b-42d3-a456-426614174000",
  branchId: "323e4567-e89b-42d3-a456-426614174000"
};

test("verified identity transition uses strict SQL", async () => {
  let calls = 0;

  const result = await transitionVerifiedSelfRegistration({
    registration,
    client: {
      async query(sql, values) {
        calls++;

        assert.deepEqual(values, [
          registration.registrationIntentId,
          registration.businessId,
          registration.branchId
        ]);

        assert.match(sql, /'SELF_REGISTERED'/);
        assert.match(sql, /approval_status = 'PENDING'/);
        assert.match(sql, /i\.consumed_at IS NOT NULL/);
        assert.match(sql, /o\.verified_at IS NOT NULL/);
        assert.match(sql, /o\.consumed_at IS NOT NULL/);
        assert.match(sql, /u\.reservation_status = 'PENDING'/);
        assert.match(sql, /b\.access_status = 'LOCKED'/);
        assert.match(sql, /br\.access_status = 'LOCKED'/);

        assert.doesNotMatch(sql, /SET approval_status = 'APPROVED'/);

        return {
          rowCount: 1,
          rows: [{
            registration_intent_id: registration.registrationIntentId,
            approval_status: "SELF_REGISTERED"
          }]
        };
      }
    }
  });

  assert.equal(result.status, "SELF_REGISTRATION_VERIFIED");
  assert.equal(calls, 1);
});

test("ineligible transition is rejected", async () => {
  const result = await transitionVerifiedSelfRegistration({
    registration,
    client: {
      async query() {
        return {
          rowCount: 0,
          rows: []
        };
      }
    }
  });

  assert.equal(result.status, "NOT_ELIGIBLE");
});

test("invalid identity prevents database query", async () => {
  let called = false;

  const result = await transitionVerifiedSelfRegistration({
    registration: {
      ...registration,
      branchId: "invalid"
    },
    client: {
      async query() {
        called = true;
      }
    }
  });

  assert.equal(result.status, "INVALID_REGISTRATION");
  assert.equal(called, false);
});

test("unexpected database result fails closed", async () => {
  await assert.rejects(
    transitionVerifiedSelfRegistration({
      registration,
      client: {
        async query() {
          return {
            rowCount: 1,
            rows: [{
              registration_intent_id:
                registration.registrationIntentId,
              approval_status: "PENDING"
            }]
          };
        }
      }
    }),
    /SELF_REGISTRATION_TRANSITION_UNCONFIRMED/
  );
});

test("SQL errors propagate for caller rollback", async () => {
  await assert.rejects(
    transitionVerifiedSelfRegistration({
      registration,
      client: {
        async query() {
          throw new Error("SIMULATED_SQL_ERROR");
        }
      }
    }),
    /SIMULATED_SQL_ERROR/
  );
});

test("missing database client is rejected", async () => {
  await assert.rejects(
    transitionVerifiedSelfRegistration({
      registration
    }),
    /DATABASE_CLIENT_REQUIRED/
  );
});