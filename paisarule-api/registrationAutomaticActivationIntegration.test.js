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

function fixture(failure) {
  const events = [];

  const client = {
    async query(sql, values) {
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) {
        events.push(sql);
        return { rowCount: null, rows: [] };
      }

      if (sql.includes(
        "INSERT INTO public.paisarule_businesses"
      )) {
        events.push("BUSINESS_SQL");
        assert.deepEqual(values, [ID, BUSINESS, BRANCH]);

        return {
          rowCount: 1,
          rows: [{
            business_id: BUSINESS,
            registration_intent_id: ID
          }]
        };
      }

      if (sql.includes(
        "INSERT INTO public.paisarule_branches"
      )) {
        events.push("BRANCH_SQL");
        assert.deepEqual(values, [ID, BUSINESS, BRANCH]);

        return {
          rowCount: 1,
          rows: [{
            branch_id: BRANCH,
            business_id: BUSINESS
          }]
        };
      }

      if (sql.includes(
        "UPDATE public.paisarule_registration_applications"
      )) {
        events.push("SELF_TRANSITION");

        assert.deepEqual(values, [ID, BUSINESS, BRANCH]);
        assert.match(sql, /'SELF_REGISTERED'/);
        assert.match(sql, /o\.consumed_at IS NOT NULL/);

        if (failure === "transition") {
          return { rowCount: 0, rows: [] };
        }

        return {
          rowCount: 1,
          rows: [{
            registration_intent_id: ID,
            approval_status: "SELF_REGISTERED"
          }]
        };
      }

      if (sql.includes(
        "INSERT INTO public.paisarule_owner_credentials"
      )) {
        events.push("CREDENTIAL_SQL");

        assert.equal(values[0], ID);
        assert.match(values[1], /^scrypt\$v1\$/);
        assert.equal(values[1].includes(PASSWORD), false);

        if (failure === "credentials") {
          return { rowCount: 0, rows: [] };
        }

        return {
          rowCount: 1,
          rows: [{ registration_intent_id: ID }]
        };
      }

      if (sql.includes(
        "UPDATE public.paisarule_owner_username_reservations"
      )) {
        events.push("USERNAME_SQL");
        assert.deepEqual(values, [ID]);

        if (failure === "username") {
          return { rowCount: 0, rows: [] };
        }

        return {
          rowCount: 1,
          rows: [{
            registration_intent_id: ID,
            username: "testowner"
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

    async finalSave({ client: received, externalTransaction }) {
      assert.equal(received, client);
      assert.equal(externalTransaction, true);

      events.push("FINAL_SAVE");

      await provisionRegistrationBusinessAndBranch({
        client: received,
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

    async initializeSubscription({ client: received }) {
      assert.equal(received, client);
      events.push("MOCK_SUBSCRIPTION_LOCK");

      return {
        status: failure === "subscription"
          ? "FAILED"
          : "SUBSCRIPTION_ACCESS_LOCKED"
      };
    }
  };

  // Neither provisionBusinessAndBranch nor
  // insertOwnerCredentials is supplied here.
  // Both REAL SQL adapters must run by default.

  return { config, events };
}

test("default SQL adapters execute in exact order", async () => {
  const f = fixture();

  const result =
    await executeAutomaticRegistrationIntegration(f.config);

  assert.equal(result.success, true);
  assert.equal(result.status, "REGISTRATION_COMMITTED");

  assert.deepEqual(f.events, [
    "BEGIN",
    "FINAL_SAVE",
    "BUSINESS_SQL",
    "BRANCH_SQL",
    "SELF_TRANSITION",
    "CREDENTIAL_SQL",
    "USERNAME_SQL",
    "MOCK_SUBSCRIPTION_LOCK",
    "COMMIT",
    "RELEASE"
  ]);

  assert.equal(JSON.stringify(result).includes(PASSWORD), false);
});

for (const failure of [
  "transition",
  "credentials",
  "username",
  "subscription"
]) {
  test(failure + " failure forces rollback", async () => {
    const f = fixture(failure);

    const result =
      await executeAutomaticRegistrationIntegration(f.config);

    assert.equal(result.success, false);

    assert.equal(f.events.includes("ROLLBACK"), true);
    assert.equal(f.events.includes("COMMIT"), false);
    assert.equal(f.events.at(-1), "RELEASE");
  });
}

test("missing subscription adapter fails before DB access", async () => {
  const f = fixture();
  delete f.config.initializeSubscription;

  await assert.rejects(
    executeAutomaticRegistrationIntegration(f.config),
    /TRUSTED_REGISTRATION_ADAPTERS_REQUIRED/
  );

  assert.deepEqual(f.events, []);
});