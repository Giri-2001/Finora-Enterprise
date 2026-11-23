"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  provisionRegistrationBusinessAndBranch
} = require("./registrationBusinessBranchProvisioning");

const registration = {
  registrationIntentId: "123e4567-e89b-42d3-a456-426614174000",
  businessId: "223e4567-e89b-42d3-a456-426614174000",
  branchId: "323e4567-e89b-42d3-a456-426614174000"
};

function fixture(failOn) {
  const queries = [];

  const client = {
    async query(sql, params) {
      queries.push({ sql, params });

      assert.match(sql, /'LOCKED'/);
      assert.doesNotMatch(sql, /'ACTIVE'/);
      assert.deepEqual(params, [
        registration.registrationIntentId,
        registration.businessId,
        registration.branchId
      ]);

      if (sql.includes("INSERT INTO public.paisarule_businesses")) {
        if (failOn === "business") {
          return { rowCount: 0, rows: [] };
        }

        return {
          rowCount: 1,
          rows: [{
            business_id: registration.businessId,
            registration_intent_id: registration.registrationIntentId
          }]
        };
      }

      if (sql.includes("INSERT INTO public.paisarule_branches")) {
        if (failOn === "branch") {
          return { rowCount: 0, rows: [] };
        }

        return {
          rowCount: 1,
          rows: [{
            branch_id: registration.branchId,
            business_id: registration.businessId
          }]
        };
      }

      throw new Error("UNEXPECTED_SQL");
    }
  };

  return { client, queries };
}

test("creates locked Business and Branch", async () => {
  const { client, queries } = fixture();

  const result = await provisionRegistrationBusinessAndBranch({
    client,
    registration
  });

  assert.equal(result.status, "BUSINESS_BRANCH_PROVISIONED");
  assert.equal(queries.length, 2);
});

test("Business failure prevents Branch insert", async () => {
  const { client, queries } = fixture("business");

  await assert.rejects(
    provisionRegistrationBusinessAndBranch({
      client,
      registration
    }),
    /BUSINESS_PROVISIONING_UNCONFIRMED/
  );

  assert.equal(queries.length, 1);
});

test("Branch failure propagates for caller rollback", async () => {
  const { client, queries } = fixture("branch");

  await assert.rejects(
    provisionRegistrationBusinessAndBranch({
      client,
      registration
    }),
    /BRANCH_PROVISIONING_UNCONFIRMED/
  );

  assert.equal(queries.length, 2);
});

test("invalid identity prevents SQL execution", async () => {
  const { client, queries } = fixture();

  const result = await provisionRegistrationBusinessAndBranch({
    client,
    registration: {
      ...registration,
      businessId: "invalid"
    }
  });

  assert.equal(result.status, "INVALID_REGISTRATION");
  assert.equal(queries.length, 0);
});