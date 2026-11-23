"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  executeAutomaticRegistrationIntegration
} = require("./registrationAutomaticIntegration");

const {
  confirmNewRegistrationLocked
} = require("./registrationLockedAccessAdapter");

const {
  provisionRegistrationBusinessAndBranch
} = require("./registrationBusinessBranchProvisioning");
const ID = "123e4567-e89b-42d3-a456-426614174000";
const BUSINESS = "223e4567-e89b-42d3-a456-426614174000";
const BRANCH = "323e4567-e89b-42d3-a456-426614174000";

function fixture(failure) {
  const events = [];

  const client = {
    async query(sql, values) {
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) {
        events.push(sql);
        return { rowCount: null, rows: [] };
      }

      if (sql.includes("INSERT INTO public.paisarule_businesses")) {
        events.push("BUSINESS");
        assert.deepEqual(values, [ID, BUSINESS, BRANCH]);
        return {
          rowCount: 1,
          rows: [{
            business_id: BUSINESS,
            registration_intent_id: ID
          }]
        };
      }

      if (sql.includes("INSERT INTO public.paisarule_branches")) {
        events.push("BRANCH");
        return {
          rowCount: 1,
          rows: [{
            branch_id: BRANCH,
            business_id: BUSINESS
          }]
        };
      }

      if (sql.includes("UPDATE public.paisarule_registration_applications")) {
        events.push("SELF_REGISTERED");
        return {
          rowCount: 1,
          rows: [{
            registration_intent_id: ID,
            approval_status: "SELF_REGISTERED"
          }]
        };
      }

      if (sql.includes("INSERT INTO public.paisarule_owner_credentials")) {
        events.push("CREDENTIALS");
        assert.match(values[1], /^scrypt\$v1\$/);

        return {
          rowCount: 1,
          rows: [{ registration_intent_id: ID }]
        };
      }

      if (sql.includes("UPDATE public.paisarule_owner_username_reservations")) {
        events.push("USERNAME_ACTIVE");

        return {
          rowCount: 1,
          rows: [{
            registration_intent_id: ID,
            username: "testowner"
          }]
        };
      }

      if (sql.includes("FOR UPDATE OF b, br")) {
        events.push("VERIFY_LOCKED");

        assert.match(sql, /approval_status = 'SELF_REGISTERED'/);
        assert.match(sql, /reservation_status = 'ACTIVE'/);

        if (failure === "locked") {
          return { rowCount: 0, rows: [] };
        }

        return {
          rowCount: 1,
          rows: [{
            registration_intent_id: ID,
            business_id: BUSINESS,
            branch_id: BRANCH,
            business_access: "LOCKED",
            branch_access: "LOCKED"
          }]
        };
      }

      throw new Error("UNEXPECTED_SQL");
    },

    release() {
      events.push("RELEASE");
    }
  };

  return {
    events,
    config: {
      pool: {
        async connect() {
          return client;
        }
      },

      finalSaveArgs: {
        registrationIntentId: ID
      },

      password: "ExampleSecure#2026",
      confirmPassword: "ExampleSecure#2026",

      async finalSave(args) {
        assert.equal(args.client, client);
        assert.equal(args.externalTransaction, true);

        events.push("FINAL_SAVE");

      await provisionRegistrationBusinessAndBranch({
        client: args.client,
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

      // Real D393 adapter, not a success mock.
      initializeSubscription: confirmNewRegistrationLocked
    }
  };
}

test("locked registration completes one transaction", async () => {
  const { events, config } = fixture();

  const result = await executeAutomaticRegistrationIntegration(config);

  assert.equal(result.success, true);
  assert.equal(result.status, "REGISTRATION_COMMITTED");

  assert.deepEqual(events, [
    "BEGIN",
    "FINAL_SAVE",
    "BUSINESS",
    "BRANCH",
    "SELF_REGISTERED",
    "CREDENTIALS",
    "USERNAME_ACTIVE",
    "VERIFY_LOCKED",
    "COMMIT",
    "RELEASE"
  ]);
});

test("missing locked state forces rollback", async () => {
  const { events, config } = fixture("locked");

  const result = await executeAutomaticRegistrationIntegration(config);

  assert.equal(result.success, false);
  assert.equal(events.includes("ROLLBACK"), true);
  assert.equal(events.includes("COMMIT"), false);
  assert.equal(events.at(-1), "RELEASE");
});

test("adapter is not a subscription entitlement", async () => {
  const { config } = fixture();

  const result = await executeAutomaticRegistrationIntegration(config);

  assert.equal(result.success, true);
  assert.equal(
    Object.prototype.hasOwnProperty.call(
      result,
      "subscriptionActive"
    ),
    false
  );

  assert.equal(
    Object.prototype.hasOwnProperty.call(
      result,
      "trialActive"
    ),
    false
  );
});