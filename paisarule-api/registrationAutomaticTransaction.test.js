"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  executeAutomaticRegistrationTransaction
} = require("./registrationAutomaticTransaction");

const ID = "123e4567-e89b-42d3-a456-426614174000";

function setup(failure) {
  const events = [];
  const client = {
    async query(sql) {
      events.push(sql);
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

  const adapters = {
    async authorizeAndConsumeOtp(received) {
      assert.equal(received, client);
      events.push("OTP");
      return {
        status: failure === "otp" ? "INVALID" : "OTP_CONSUMED"
      };
    },

    async createRegistration(received) {
      assert.equal(received, client);
      events.push("REGISTRATION");
      return {
        status: failure === "registration"
          ? "FAILED"
          : "REGISTRATION_CREATED",
        registrationIntentId: ID
      };
    },

    async createOwnerCredentials(received, id) {
      assert.equal(received, client);
      assert.equal(id, ID);
      events.push("CREDENTIALS");
      return {
        status: failure === "credentials"
          ? "FAILED"
          : "CREDENTIAL_INSERTED"
      };
    },

    async initializeSubscription(received, id) {
      assert.equal(received, client);
      assert.equal(id, ID);
      events.push("SUBSCRIPTION");
      return {
        status: failure === "subscription"
          ? "FAILED"
          : "SUBSCRIPTION_ACCESS_LOCKED"
      };
    }
  };

  return { pool, events, adapters };
}

test("successful registration commits once", async () => {
  const context = setup();

  const result = await executeAutomaticRegistrationTransaction({
    pool: context.pool,
    ...context.adapters
  });

  assert.equal(result.status, "REGISTRATION_COMMITTED");

  assert.deepEqual(context.events, [
    "BEGIN",
    "OTP",
    "REGISTRATION",
    "CREDENTIALS",
    "SUBSCRIPTION",
    "COMMIT",
    "RELEASE"
  ]);
});

for (const failure of [
  "otp",
  "registration",
  "credentials",
  "subscription"
]) {
  test(failure + " failure rolls back", async () => {
    const context = setup(failure);

    const result = await executeAutomaticRegistrationTransaction({
      pool: context.pool,
      ...context.adapters
    });

    assert.equal(result.success, false);
    assert.equal(
      result.status,
      "REGISTRATION_FAILED_OR_UNCONFIRMED"
    );

    assert.equal(context.events.includes("COMMIT"), false);
    assert.equal(context.events.includes("ROLLBACK"), true);
    assert.equal(context.events.at(-1), "RELEASE");
  });
}

test("missing trusted adapter fails before DB access", async () => {
  let connected = false;

  await assert.rejects(
    executeAutomaticRegistrationTransaction({
      pool: {
        async connect() {
          connected = true;
          throw new Error("SHOULD_NOT_CONNECT");
        }
      }
    }),
    /REGISTRATION_STEPS_REQUIRED/
  );

  assert.equal(connected, false);
});