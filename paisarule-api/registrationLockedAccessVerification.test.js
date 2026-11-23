"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  verifyLockedSelfRegisteredOwner
} = require("./registrationLockedAccessVerification");

const registration = {
  registrationIntentId: "123e4567-e89b-42d3-a456-426614174000",
  businessId: "223e4567-e89b-42d3-a456-426614174000",
  branchId: "323e4567-e89b-42d3-a456-426614174000"
};

function fixture(mode = "success") {
  let calls = 0;

  const client = {
    async query(sql, values) {
      calls++;

      assert.deepEqual(values, [
        registration.registrationIntentId,
        registration.businessId,
        registration.branchId
      ]);

      assert.match(sql, /approval_status = 'SELF_REGISTERED'/);
      assert.match(sql, /reservation_status = 'ACTIVE'/);
      assert.match(sql, /businesses b/);
      assert.match(sql, /branches br/);
      assert.match(sql, /owner_credentials c/);
      assert.match(sql, /FOR UPDATE OF b, br/);
      assert.match(sql, /b\.access_status = 'LOCKED'/);
      assert.match(sql, /br\.access_status = 'LOCKED'/);

      if (mode === "missing") {
        return { rowCount: 0, rows: [] };
      }

      if (mode === "error") {
        throw new Error("SIMULATED_SQL_FAILURE");
      }

      return {
        rowCount: 1,
        rows: [{
          registration_intent_id:
            registration.registrationIntentId,
          business_id: registration.businessId,
          branch_id: registration.branchId,
          business_access:
            mode === "active" ? "ACTIVE" : "LOCKED",
          branch_access: "LOCKED"
        }]
      };
    }
  };

  return { client, getCalls: () => calls };
}

test("locked registered Owner is verified", async () => {
  const f = fixture();

  const result = await verifyLockedSelfRegisteredOwner({
    client: f.client,
    registration
  });

  assert.equal(
    result.status,
    "LOCKED_REGISTRATION_VERIFIED"
  );

  assert.equal(f.getCalls(), 1);
});

test("missing account is not eligible", async () => {
  const f = fixture("missing");

  const result = await verifyLockedSelfRegisteredOwner({
    client: f.client,
    registration
  });

  assert.equal(
    result.status,
    "REGISTRATION_NOT_ELIGIBLE"
  );
});

test("unexpected ACTIVE access fails closed", async () => {
  const f = fixture("active");

  await assert.rejects(
    verifyLockedSelfRegisteredOwner({
      client: f.client,
      registration
    }),
    /LOCKED_ACCESS_VERIFICATION_UNCONFIRMED/
  );
});

test("invalid identity prevents SQL query", async () => {
  const f = fixture();

  const result = await verifyLockedSelfRegisteredOwner({
    client: f.client,
    registration: {
      ...registration,
      branchId: "invalid"
    }
  });

  assert.equal(result.status, "INVALID_REGISTRATION");
  assert.equal(f.getCalls(), 0);
});

test("SQL failure propagates for rollback", async () => {
  const f = fixture("error");

  await assert.rejects(
    verifyLockedSelfRegisteredOwner({
      client: f.client,
      registration
    }),
    /SIMULATED_SQL_FAILURE/
  );
});

test("missing client is rejected", async () => {
  await assert.rejects(
    verifyLockedSelfRegisteredOwner({ registration }),
    /DATABASE_CLIENT_REQUIRED/
  );
});