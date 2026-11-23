"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  executeAutomaticRegistrationIntegration
} = require("./registrationAutomaticIntegration");

const {
  provisionRegistrationBusinessAndBranch
} = require("./registrationBusinessBranchProvisioning");
const ID = "123e4567-e89b-42d3-a456-426614174000";
const BUSINESS = "223e4567-e89b-42d3-a456-426614174000";
const BRANCH = "323e4567-e89b-42d3-a456-426614174000";
const PASSWORD = "ExampleSecure#2026";

function fixture(failBranch = false) {
  const events = [];

  const client = {
    async query(sql, values) {
      if (sql === "BEGIN" ||
          sql === "COMMIT" ||
          sql === "ROLLBACK") {
        events.push(sql);
        return { rowCount: null, rows: [] };
      }

      if (sql.includes("INSERT INTO public.paisarule_businesses")) {
        events.push("REAL_BUSINESS_SQL");

        assert.deepEqual(values, [ID, BUSINESS, BRANCH]);
        assert.match(sql, /'LOCKED'/);

        return {
          rowCount: 1,
          rows: [{
            business_id: BUSINESS,
            registration_intent_id: ID
          }]
        };
      }

      if (sql.includes("INSERT INTO public.paisarule_branches")) {
        events.push("REAL_BRANCH_SQL");

        assert.deepEqual(values, [ID, BUSINESS, BRANCH]);
        assert.match(sql, /'LOCKED'/);

        if (failBranch) {
          return { rowCount: 0, rows: [] };
        }

        return {
          rowCount: 1,
          rows: [{
            branch_id: BRANCH,
            business_id: BUSINESS
          }]
        };
      }

      throw new Error("UNEXPECTED_SQL");
    },

    release() {
      events.push("RELEASE");
    }
  };

  const config = {
    pool: {
      async connect() {
        return client;
      }
    },

    finalSaveArgs: {
      registrationIntentId: ID
    },

    password: PASSWORD,
    confirmPassword: PASSWORD,

    async finalSave({ client: supplied, externalTransaction }) {
      assert.equal(supplied, client);
      assert.equal(externalTransaction, true);
      events.push("FINAL_SAVE");

      await provisionRegistrationBusinessAndBranch({
        client: supplied,
        registration: {
          registrationIntentId: ID,
          businessId: BUSINESS,
          branchId: BRANCH
        }
      });

      return {
        status: "PENDING",
        registrationIntentId: ID,
        businessId: BUSINESS,
        branchId: BRANCH
      };
    },

    async insertOwnerCredentials({ client: supplied, passwordHash }) {
      assert.equal(supplied, client);
      assert.match(passwordHash, /^scrypt\$v1\$/);
      events.push("MOCK_CREDENTIALS");
      return { status: "CREDENTIAL_INSERTED" };
    },

    async initializeSubscription({ client: supplied }) {
      assert.equal(supplied, client);
      events.push("MOCK_SUBSCRIPTION");
      return { status: "SUBSCRIPTION_ACCESS_LOCKED" };
    }
  };

  // Intentionally NO provisionBusinessAndBranch callback:
  // the actual D384 SQL adapter must run by default.
  return { config, events };
}

test("default adapter executes real Business and Branch SQL", async () => {
  const { config, events } = fixture();

  const result =
    await executeAutomaticRegistrationIntegration(config);

  assert.equal(result.status, "REGISTRATION_COMMITTED");

  assert.deepEqual(events, [
    "BEGIN",
    "FINAL_SAVE",
    "REAL_BUSINESS_SQL",
    "REAL_BRANCH_SQL",
    "MOCK_CREDENTIALS",
    "MOCK_SUBSCRIPTION",
    "COMMIT",
    "RELEASE"
  ]);
});

test("Branch SQL failure forces outer rollback", async () => {
  const { config, events } = fixture(true);

  const result =
    await executeAutomaticRegistrationIntegration(config);

  assert.equal(result.success, false);

  assert.deepEqual(events, [
    "BEGIN",
    "FINAL_SAVE",
    "REAL_BUSINESS_SQL",
    "REAL_BRANCH_SQL",
    "ROLLBACK",
    "RELEASE"
  ]);
});