"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  executeAutomaticRegistrationIntegration
} = require("./registrationAutomaticIntegration");

const ID = "123e4567-e89b-42d3-a456-426614174000";
const BUSINESS = "223e4567-e89b-42d3-a456-426614174000";
const BRANCH = "323e4567-e89b-42d3-a456-426614174000";
const PASSWORD = "ExampleSecure#2026";

function fixture(failure) {
  const events = [];

  const client = {
    async query(sql) {
      events.push(sql);

      if (failure === "commit" && sql === "COMMIT") {
        throw new Error("SIMULATED_COMMIT_FAILURE");
      }
    },
    release() {
      events.push("RELEASE");
    }
  };

  const pool = {
    async connect() {
      return client;
    }
  };

  const config = {
    pool,
    finalSaveArgs: {
      registrationIntentId: ID
    },
    password: PASSWORD,
    confirmPassword: PASSWORD,

    async finalSave(args) {
      assert.equal(args.client, client);
      assert.equal(args.externalTransaction, true);

      events.push("FINAL_SAVE");

      if (failure === "final") {
        throw new Error("SIMULATED_FINAL_SAVE_FAILURE");
      }

      if (failure !== "pending") {
        events.push("PROVISION");

        if (failure === "provision") {
          throw new Error("SIMULATED_PROVISION_FAILURE");
        }
      }

      return {
        status: failure === "pending" ? "INVALID" : "PENDING",
        registrationIntentId: ID,
        businessId: BUSINESS,
        branchId: BRANCH
      };
    },

    async insertOwnerCredentials({ client: received, passwordHash }) {
      assert.equal(received, client);
      assert.equal(passwordHash.startsWith("scrypt$v1$"), true);
      assert.equal(passwordHash.includes(PASSWORD), false);

      events.push("CREDENTIALS");

      return {
        status: failure === "credentials"
          ? "FAILED"
          : "CREDENTIAL_INSERTED"
      };
    },

    async initializeSubscription({ client: received }) {
      assert.equal(received, client);
      events.push("SUBSCRIPTION");

      return {
        status: failure === "subscription"
          ? "FAILED"
          : "SUBSCRIPTION_ACCESS_LOCKED"
      };
    }
  };

  return { config, events };
}

test("full mocked integration commits once", async () => {
  const { config, events } = fixture();

  const result =
    await executeAutomaticRegistrationIntegration(config);

  assert.deepEqual(result, {
    success: true,
    status: "REGISTRATION_COMMITTED",
    registrationIntentId: ID
  });

  assert.deepEqual(events, [
    "BEGIN",
    "FINAL_SAVE",
    "PROVISION",
    "CREDENTIALS",
    "SUBSCRIPTION",
    "COMMIT",
    "RELEASE"
  ]);

  assert.equal(JSON.stringify(result).includes(PASSWORD), false);
});

for (const failure of [
  "final",
  "pending",
  "provision",
  "credentials",
  "subscription",
  "commit"
]) {
  test(failure + " failure never reports success", async () => {
    const { config, events } = fixture(failure);

    const result =
      await executeAutomaticRegistrationIntegration(config);

    assert.equal(result.success, false);
    assert.equal(
      result.status,
      "REGISTRATION_FAILED_OR_UNCONFIRMED"
    );

    assert.equal(events.includes("ROLLBACK"), true);
    assert.equal(events.at(-1), "RELEASE");
  });
}

test("password mismatch prevents database connection", async () => {
  const { config, events } = fixture();

  config.confirmPassword = "DifferentPassword#2026";

  const result =
    await executeAutomaticRegistrationIntegration(config);

  assert.equal(result.status, "PASSWORD_MISMATCH");
  assert.deepEqual(events, []);
});

test("missing production adapters is rejected", async () => {
  const { config, events } = fixture();

  delete config.initializeSubscription;

  await assert.rejects(
    executeAutomaticRegistrationIntegration(config),
    /TRUSTED_REGISTRATION_ADAPTERS_REQUIRED/
  );

  assert.deepEqual(events, []);
});

test("invalid final-save identity fails closed", async () => {
  const { config, events } = fixture();

  config.finalSave = async () => {
    events.push("FINAL_SAVE");
    return {
      status: "PENDING",
      registrationIntentId: BRANCH,
      businessId: BUSINESS,
      branchId: BRANCH
    };
  };

  const result =
    await executeAutomaticRegistrationIntegration(config);

  assert.equal(result.success, false);
  assert.equal(events.includes("ROLLBACK"), true);
  assert.equal(events.includes("PROVISION"), false);
});