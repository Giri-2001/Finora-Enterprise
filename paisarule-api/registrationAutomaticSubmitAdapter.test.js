"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationAutomaticSubmitAdapter
} = require("./registrationAutomaticSubmitAdapter");

const ID = "123e4567-e89b-42d3-a456-426614174000";
const CHALLENGE = "123e4567-e89b-42d3-a456-426614174001";

const TOKEN_SECRET = "trusted-server-intent-secret-32-bytes-minimum";
const RATE_SECRET = "separate-trusted-rate-secret-32-bytes-minimum";

function validBody() {
  return {
    registrationIntentId: ID,
    email: "owner@gmail.com",
    challengeId: CHALLENGE,
    bearerToken: "a".repeat(64),
    profile: {
      businessName: "Test Finance",
      branchArea: "Test Branch",
      ownerName: "Test Owner",
      whatsapp: "9876543210",
      username: "r81owner"
    },
    password: "StrongPassword123!",
    confirmPassword: "StrongPassword123!"
  };
}

function create(options = {}) {
  return createRegistrationAutomaticSubmitAdapter({
    pool: { connect() {
      throw new Error("UNEXPECTED_DATABASE_CONNECTION");
    }},
    tokenSecret: TOKEN_SECRET,
    rateSecret: RATE_SECRET,
    executeIntegration: async () => ({
      success: true,
      status: "REGISTRATION_COMMITTED",
      registrationIntentId: ID
    }),
    ...options
  });
}

test("rejects missing pool during construction", () => {
  assert.throws(
    () => createRegistrationAutomaticSubmitAdapter({
      tokenSecret: TOKEN_SECRET,
      rateSecret: RATE_SECRET
    }),
    /PG_POOL_REQUIRED/
  );
});

test("rejects missing or shared secrets", () => {
  assert.throws(
    () => create({ tokenSecret: "" }),
    /DISTINCT_STRONG_SECRETS_REQUIRED/
  );

  assert.throws(
    () => create({ rateSecret: TOKEN_SECRET }),
    /DISTINCT_STRONG_SECRETS_REQUIRED/
  );
});

test("rejects invalid body before integration", async () => {
  let called = false;
  const adapter = create({
    executeIntegration: async () => {
      called = true;
      throw new Error("MUST_NOT_RUN");
    }
  });

  const result = await adapter.submit({ body: {} });

  assert.equal(result.statusCode, 400);
  assert.equal(result.body.success, false);
  assert.equal(called, false);
});

test("rejects password mismatch before integration", async () => {
  let called = false;
  const body = validBody();
  body.confirmPassword = "DifferentPassword123!";

  const adapter = create({
    executeIntegration: async () => {
      called = true;
    }
  });

  const result = await adapter.submit({ body });

  assert.equal(result.statusCode, 400);
  assert.equal(result.body.error, "PASSWORD_MISMATCH");
  assert.equal(called, false);
});

test("passes trusted secrets, returns locked registration", async () => {
  let received;

  const adapter = create({
    executeIntegration: async (args) => {
      received = args;
      return {
        success: true,
        status: "REGISTRATION_COMMITTED",
        registrationIntentId: ID
      };
    }
  });

  const result = await adapter.submit({ body: validBody() });

  assert.equal(result.statusCode, 201);
  assert.equal(result.body.status, "SELF_REGISTERED");
  assert.equal(result.body.accessStatus, "LOCKED");
  assert.equal(received.finalSaveArgs.tokenSecret, TOKEN_SECRET);
  assert.equal(received.finalSaveArgs.rateSecret, RATE_SECRET);
  assert.equal(received.finalSaveArgs.registrationIntentId, ID);
  assert.equal(typeof received.initializeSubscription, "function");
  assert.equal(result.body.password, undefined);
  assert.equal(result.body.passwordHash, undefined);
  assert.equal(result.body.bearerToken, undefined);
});

test("does not report success on failed integration", async () => {
  const adapter = create({
    executeIntegration: async () => ({
      success: false,
      status: "REGISTRATION_FAILED_OR_UNCONFIRMED"
    })
  });

  const result = await adapter.submit({ body: validBody() });

  assert.equal(result.statusCode, 409);
  assert.equal(result.body.success, false);
});

test("rejects mismatched committed registration identity", async () => {
  const adapter = create({
    executeIntegration: async () => ({
      success: true,
      status: "REGISTRATION_COMMITTED",
      registrationIntentId:
        "123e4567-e89b-42d3-a456-426614174099"
    })
  });

  const result = await adapter.submit({ body: validBody() });

  assert.equal(result.statusCode, 409);
  assert.equal(result.body.success, false);
});

test("hides thrown integration errors", async () => {
  const adapter = create({
    executeIntegration: async () => {
      throw new Error("SENSITIVE_INTERNAL_ERROR");
    }
  });

  const result = await adapter.submit({ body: validBody() });

  assert.equal(result.statusCode, 503);
  assert.equal(
    result.body.error,
    "REGISTRATION_SERVICE_UNAVAILABLE"
  );
  assert.equal(
    JSON.stringify(result).includes("SENSITIVE_INTERNAL_ERROR"),
    false
  );
});