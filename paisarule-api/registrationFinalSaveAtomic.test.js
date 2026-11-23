"use strict";

const assert = require("node:assert/strict");

const {
  createRegistrationIntentCredential
} = require("./registrationIntentAuth");

const {
  submitRegistrationApplicationAtomic
} = require("./registrationFinalSaveAtomic");

const intentId = "11111111-1111-4111-8111-111111111111";
const challengeId = "22222222-2222-4222-8222-222222222222";
const requestId = "33333333-3333-4333-8333-333333333333";
const tokenSecret = "save-token-secret-" + "x".repeat(48);
const rateSecret = "save-rate-secret-" + "y".repeat(48);
const now = 1800000000000;

const credential = createRegistrationIntentCredential({
  registrationIntentId: intentId,
  email: "owner@gmail.com",
  tokenSecret
});

let total = 0;
let failed = 0;

function fixture(options = {}) {
  const calls = [];
  let active = false;
  let staged = null;
  let gmailKey = null;

  let committed = {
    application: false,
    otpConsumed: false,
    intentConsumed: false
  };

  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });

      if (sql === "BEGIN") {
        assert.equal(active, false);
        active = true;
        staged = { ...committed };
        return { rows: [], rowCount: 0 };
      }

      if (sql === "COMMIT") {
        assert.equal(active, true);
        committed = { ...staged };
        active = false;
        return { rows: [], rowCount: 0 };
      }

      if (sql === "ROLLBACK") {
        assert.equal(active, true);
        staged = null;
        active = false;
        return { rows: [], rowCount: 0 };
      }

      assert.equal(active, true, "SQL must be transactional");

      if (sql.includes("pg_advisory_xact_lock")) {
        return { rows: [], rowCount: 1 };
      }

      if (sql.includes(
        "INSERT INTO paisarule_registration_otp_gmail_security"
      )) {
        gmailKey = params[0];
        return { rows: [], rowCount: 0 };
      }

      if (/FROM\s+paisarule_registration_otp_gmail_security\s+WHERE/i.test(sql)) {
        return {
          rows: [{
            gmail_key: gmailKey,
            failed_attempts: options.gmailLocked ? 5 : 0,
            locked_until: options.gmailLocked
              ? new Date(now + 900000) : null,
            database_now: new Date(now)
          }],
          rowCount: 1
        };
      }

      if (/FROM\s+paisarule_registration_intents\s+WHERE/i.test(sql)) {
        return {
          rows: [{
            registration_intent_id: intentId,
            email: "owner@gmail.com",
            token_digest: credential.tokenDigest,
            expires_at: new Date(
              now + (options.intentExpired ? -1 : 3600000)
            ),
            revoked_at: options.intentRevoked
              ? new Date(now - 1000) : null,
            consumed_at: options.intentConsumed
              ? new Date(now - 1000) : null,
            database_now: new Date(now)
          }],
          rowCount: 1
        };
      }

      if (sql.includes("FOR UPDATE OF otp")) {
        return {
          rows: [{
            registration_intent_id: intentId,
            email: "owner@gmail.com",
            challenge_id: challengeId,
            request_id: requestId,
            issued_at: new Date(now - 300000),
            expires_at: new Date(now + 300000),
            verified_at: options.unverified
              ? null : new Date(now - 60000),
            consumed_at: options.otpConsumed
              ? new Date(now - 1000) : null,
            revoked_at: options.otpRevoked
              ? new Date(now - 1000) : null,
            delivery_status: options.delivery || "SENT",
            database_now: new Date(now)
          }],
          rowCount: 1
        };
      }

      if (/INSERT\s+INTO\s+paisarule_registration_applications/i.test(sql)) {
        if (options.failInsert) {
          return { rows: [], rowCount: 0 };
        }

        assert.equal(params[0], intentId);
        assert.equal(params[1], "owner@gmail.com");
        assert.match(params[2], /^[0-9a-f-]{36}$/);
        assert.match(params[3], /^[0-9a-f-]{36}$/);
        assert.notEqual(params[2], params[3]);

        assert.ok(sql.includes("submission_clock"));
        assert.ok(sql.includes("INTERVAL '24 hours'"));

        staged.application = true;

        return {
          rows: [{
            registration_intent_id: intentId,
            business_id: params[2],
            branch_id: params[3],
            approval_status: "PENDING"
          }],
          rowCount: 1
        };
      }

      if (/UPDATE\s+paisarule_registration_otp\s/i.test(sql)) {
        assert.ok(sql.includes("delivery_status = 'SENT'"));
        assert.deepEqual(params, [
          intentId, "owner@gmail.com", challengeId, requestId
        ]);

        if (options.failOtpConsumption) {
          return { rows: [], rowCount: 0 };
        }

        staged.otpConsumed = true;

        return {
          rows: [{ challenge_id: challengeId }],
          rowCount: 1
        };
      }

      if (/UPDATE\s+paisarule_registration_intents\s/i.test(sql)) {
        assert.deepEqual(params, [
          intentId, "owner@gmail.com"
        ]);

        if (options.failIntentConsumption) {
          return { rows: [], rowCount: 0 };
        }

        staged.intentConsumed = true;

        return {
          rows: [{ registration_intent_id: intentId }],
          rowCount: 1
        };
      }

      if (typeof sql === "string" &&
          sql.includes("INSERT INTO public.paisarule_owner_username_reservations")) {
        return {
          rowCount: 1,
          rows: [{
            username: params[0],
            registration_intent_id: params[1],
            reservation_status: "PENDING"
          }]
        };
      }

      if (typeof sql === "string" &&
          sql.includes("INSERT INTO paisarule_registration_application_profiles")) {
        return {
          rowCount: 1,
          rows: [{
            registration_intent_id: params[0],
            username: "testbranch1"
          }]
        };
      }

      // PAISARULE_D461_R6_MOCK
      // Business and Branch must follow the application/profile.
      if (/INSERT\s+INTO\s+(?:public\.)?paisarule_businesses\s*\(/i.test(sql)) {
        assert.equal(active, true);
        assert.equal(staged.application, true);
        assert.equal(params[0], intentId);
        assert.match(params[1], /^[0-9a-f-]{36}$/);
        assert.match(params[2], /^[0-9a-f-]{36}$/);
        assert.match(sql, /'LOCKED'/);

        return {
          rowCount: 1,
          rows: [{
            business_id: params[1],
            registration_intent_id: params[0]
          }]
        };
      }

      if (/INSERT\s+INTO\s+(?:public\.)?paisarule_branches\s*\(/i.test(sql)) {
        assert.equal(active, true);
        assert.equal(staged.application, true);
        assert.equal(params[0], intentId);
        assert.match(params[1], /^[0-9a-f-]{36}$/);
        assert.match(params[2], /^[0-9a-f-]{36}$/);
        assert.match(sql, /'LOCKED'/);

        return {
          rowCount: 1,
          rows: [{
            branch_id: params[2],
            business_id: params[1]
          }]
        };
      }
      throw new Error("UNEXPECTED_SQL");
    }
  };

  return {
    client,
    calls,
    get active() { return active; },
    get state() { return committed; }
  };
}

function args(x, overrides = {}) {
  return {
    client: x.client,
    registrationIntentId: intentId,
    email: "OWNER@GMAIL.COM",
    challengeId,
    bearerToken: credential.bearerToken,
    tokenSecret,
    rateSecret,
    // PAISARULE_D220_R2_PROFILE
    profile: {
      businessName: "Sri Lakshmi Finance",
      branchArea: "Piler Branch",
      ownerName: "Test Owner",
      whatsapp: "9876543210",
      username: "testbranch1"
    },
    ...overrides
  };
}

async function check(name, fn) {
  total++;
  try {
    await fn();
    console.log("PASS: " + name);
  } catch (error) {
    failed++;
    console.error("FAIL: " + name + " - " + error.message);
  }
}

function rolledBack(x) {
  assert.equal(x.calls.at(-1).sql, "ROLLBACK");
  assert.equal(x.active, false);
  assert.equal(x.state.application, false);
  assert.equal(x.state.otpConsumed, false);
  assert.equal(x.state.intentConsumed, false);
}

async function run() {
  await check("Verified OTP creates PENDING application", async () => {
    const x = fixture();
    const result = await submitRegistrationApplicationAtomic(args(x));

    assert.equal(result.status, "PENDING");
    assert.match(result.businessId, /^[0-9a-f-]{36}$/);
    assert.match(result.branchId, /^[0-9a-f-]{36}$/);
    assert.equal(x.state.application, true);
    assert.equal(x.state.otpConsumed, true);
    assert.equal(x.state.intentConsumed, true);
    assert.equal(x.calls.at(-1).sql, "COMMIT");
  });

  await check("Application and consumption use one transaction", async () => {
    const x = fixture();
    await submitRegistrationApplicationAtomic(args(x));

    assert.equal(x.calls.filter(c => c.sql === "BEGIN").length, 1);
    assert.equal(x.calls.filter(c => c.sql === "COMMIT").length, 1);
    assert.equal(x.active, false);
  });

  await check("Wrong bearer token prevents application", async () => {
    const x = fixture();
    const result = await submitRegistrationApplicationAtomic(
      args(x, { bearerToken: "f".repeat(64) })
    );
    assert.equal(result.status, "UNAUTHORIZED");
    rolledBack(x);
  });

  await check("Missing token rejected before BEGIN", async () => {
    const x = fixture();
    const result = await submitRegistrationApplicationAtomic(
      args(x, { bearerToken: undefined })
    );
    assert.equal(result.status, "INVALID_REQUEST");
    assert.equal(x.calls.length, 0);
  });

  await check("Unverified OTP prevents application", async () => {
    const x = fixture({ unverified: true });
    const result = await submitRegistrationApplicationAtomic(args(x));

    assert.equal(result.status, "NOT_VERIFIED");
    rolledBack(x);
  });

  await check("FAILED email delivery prevents application", async () => {
    const x = fixture({ delivery: "FAILED" });
    const result = await submitRegistrationApplicationAtomic(args(x));

    assert.equal(result.status, "DELIVERY_NOT_CONFIRMED");
    rolledBack(x);
  });

  await check("Revoked OTP prevents application", async () => {
    const x = fixture({ otpRevoked: true });
    const result = await submitRegistrationApplicationAtomic(args(x));

    assert.equal(result.status, "REVOKED");
    rolledBack(x);
  });

  await check("Consumed OTP prevents replay", async () => {
    const x = fixture({ otpConsumed: true });
    const result = await submitRegistrationApplicationAtomic(args(x));

    assert.equal(result.status, "ALREADY_CONSUMED");
    rolledBack(x);
  });

  await check("Consumed Intent prevents replay", async () => {
    const x = fixture({ intentConsumed: true });
    const result = await submitRegistrationApplicationAtomic(args(x));

    assert.equal(result.status, "CONSUMED");
    rolledBack(x);
  });

  await check("Application INSERT failure rolls back", async () => {
    const x = fixture({ failInsert: true });
    await assert.rejects(
      submitRegistrationApplicationAtomic(args(x)),
      /APPLICATION_INSERT_CONFLICT/
    );
    rolledBack(x);
  });

  await check("OTP consumption conflict rolls back INSERT", async () => {
    const x = fixture({ failOtpConsumption: true });
    await assert.rejects(
      submitRegistrationApplicationAtomic(args(x)),
      /OTP_CONSUMPTION_CONFLICT/
    );
    rolledBack(x);
  });

  await check("Intent consumption conflict rolls back both", async () => {
    const x = fixture({ failIntentConsumption: true });
    await assert.rejects(
      submitRegistrationApplicationAtomic(args(x)),
      /INTENT_CONSUMPTION_CONFLICT/
    );
    rolledBack(x);
  });

  console.log("");
  console.log("TOTAL_TESTS=" + total);
  console.log("FAILED_TESTS=" + failed);
  console.log(
    "FINAL_SAVE_ATOMIC_RESULT=" +
    (failed === 0 ? "PASS" : "FAIL")
  );

  if (failed > 0) {
    process.exitCode = 1;
  }
}

run().catch(error => {
  console.error("FAIL: Test runner " + error.message);
  process.exitCode = 1;
});