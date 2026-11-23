"use strict";

const assert = require("node:assert/strict");

const {
  createRegistrationIntentCredential
} = require("./registrationIntentAuth");

const {
  submitRegistrationApplicationAtomic
} = require("./registrationFinalSaveAtomic");

const intent =
  "11111111-1111-4111-8111-111111111111";
const challenge =
  "22222222-2222-4222-8222-222222222222";
const request =
  "33333333-3333-4333-8333-333333333333";

const now = 1800000000000;
const tokenSecret = "adversarial-token-" + "a".repeat(48);
const rateSecret = "adversarial-rate-" + "b".repeat(48);

const credential = createRegistrationIntentCredential({
  registrationIntentId: intent,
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

      if (sql === "ROLLBACK") {
        assert.equal(active, true);
        staged = null;
        active = false;
        return { rows: [], rowCount: 0 };
      }

      if (sql === "COMMIT") {
        assert.equal(active, true);
        committed = { ...staged };
        active = false;
        return { rows: [], rowCount: 0 };
      }

      assert.equal(active, true, "QUERY_OUTSIDE_TRANSACTION");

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
              ? new Date(now + 900000)
              : null,
            database_now: new Date(now)
          }],
          rowCount: 1
        };
      }

      if (/FROM\s+paisarule_registration_intents\s+WHERE/i.test(sql)) {
        assert.ok(sql.includes("FOR UPDATE"));

        return {
          rows: [{
            registration_intent_id: intent,
            email: "owner@gmail.com",
            token_digest: credential.tokenDigest,
            expires_at: new Date(
              now + (options.intentExpired ? -1 : 3600000)
            ),
            revoked_at: options.intentRevoked
              ? new Date(now - 1000)
              : null,
            consumed_at: options.intentConsumed
              ? new Date(now - 1000)
              : null,
            database_now: new Date(now)
          }],
          rowCount: 1
        };
      }

      if (sql.includes("FOR UPDATE OF otp")) {
        assert.ok(sql.includes(
          "delivery.request_id = otp.request_id"
        ));

        return {
          rows: [{
            registration_intent_id: intent,
            email: "owner@gmail.com",
            challenge_id: challenge,
            request_id: request,
            issued_at: new Date(now - 300000),
            expires_at: new Date(now + 300000),
            verified_at: options.unverified
              ? null : new Date(now - 60000),
            consumed_at: options.otpConsumed
              ? new Date(now - 1000)
              : null,
            revoked_at: options.otpRevoked
              ? new Date(now - 1000)
              : null,
            delivery_status: options.delivery || "SENT",
            database_now: new Date(now)
          }],
          rowCount: 1
        };
      }

      if (/INSERT\s+INTO\s+paisarule_registration_applications/i.test(sql)) {
        if (options.duplicateInsert) {
          const error = new Error(
            "MOCK_UNIQUE_VIOLATION"
          );
          error.code = "23505";
          throw error;
        }

        if (options.insertError) {
          throw new Error("MOCK_INSERT_FAILURE");
        }

        assert.equal(params[0], intent);
        assert.equal(params[1], "owner@gmail.com");
        assert.match(
          params[2],
          /^[0-9a-f]{8}-[0-9a-f-]{27}$/i
        );
        assert.match(
          params[3],
          /^[0-9a-f]{8}-[0-9a-f-]{27}$/i
        );
        assert.notEqual(params[2], params[3]);

        assert.ok(sql.includes("submission_clock"));
        assert.ok(sql.includes("'PENDING'"));

        staged.application = true;

        return {
          rowCount: 1,
          rows: [{
            registration_intent_id: intent,
            business_id: params[2],
            branch_id: params[3],
            approval_status: "PENDING"
          }]
        };
      }

      if (/UPDATE\s+paisarule_registration_otp\s/i.test(sql)) {
        assert.ok(sql.includes("consumed_at IS NULL"));
        assert.ok(sql.includes(
          "delivery.delivery_status = 'SENT'"
        ));

        if (options.otpConflict) {
          return { rowCount: 0, rows: [] };
        }

        staged.otpConsumed = true;

        return {
          rowCount: 1,
          rows: [{ challenge_id: challenge }]
        };
      }

      if (/UPDATE\s+paisarule_registration_intents\s/i.test(sql)) {
        assert.ok(sql.includes("consumed_at IS NULL"));

        if (options.intentConflict) {
          return { rowCount: 0, rows: [] };
        }

        staged.intentConsumed = true;

        return {
          rowCount: 1,
          rows: [{ registration_intent_id: intent }]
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

      if (typeof sql === "string" &&
          sql.includes("INSERT INTO public.paisarule_businesses")) {
        assert.equal(params[0], intent);
        assert.equal(staged.application, true);
        return {
          rowCount: 1,
          rows: [{
            business_id: params[1],
            registration_intent_id: params[0]
          }]
        };
      }

      if (typeof sql === "string" &&
          sql.includes("INSERT INTO public.paisarule_branches")) {
        assert.equal(params[0], intent);
        assert.equal(staged.application, true);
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
    registrationIntentId: intent,
    email: "owner@gmail.com",
    challengeId: challenge,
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

function assertRollback(x) {
  assert.equal(x.active, false);
  assert.equal(x.calls.at(-1).sql, "ROLLBACK");
  assert.equal(
    x.calls.some(c => c.sql === "COMMIT"),
    false
  );
  assert.deepEqual(x.state, {
    application: false,
    otpConsumed: false,
    intentConsumed: false
  });
}

function noApplicationSql(x) {
  assert.equal(
    x.calls.some(c =>
      /INSERT\s+INTO\s+paisarule_registration_applications/i.test(c.sql)
    ),
    false
  );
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

async function run() {
  await check("Invalid intent rejected before transaction", async () => {
    const x = fixture();
    const r = await submitRegistrationApplicationAtomic(
      args(x, { registrationIntentId: "invalid" })
    );

    assert.equal(r.status, "INVALID_REQUEST");
    assert.equal(x.calls.length, 0);
  });

  await check("Invalid challenge rejected before transaction", async () => {
    const x = fixture();
    const r = await submitRegistrationApplicationAtomic(
      args(x, { challengeId: "invalid" })
    );

    assert.equal(r.status, "INVALID_REQUEST");
    assert.equal(x.calls.length, 0);
  });

  await check("Wrong Gmail rejected before transaction", async () => {
    const x = fixture();
    const r = await submitRegistrationApplicationAtomic(
      args(x, { email: "owner@example.com" })
    );

    assert.equal(r.status, "INVALID_REQUEST");
    assert.equal(x.calls.length, 0);
  });

  await check("Active Gmail lock blocks application", async () => {
    const x = fixture({ gmailLocked: true });
    const r = await submitRegistrationApplicationAtomic(args(x));

    assert.equal(r.status, "LOCKED");
    assertRollback(x);
    noApplicationSql(x);
  });

  await check("Revoked intent blocks application", async () => {
    const x = fixture({ intentRevoked: true });
    const r = await submitRegistrationApplicationAtomic(args(x));

    assert.equal(r.status, "REVOKED");
    assertRollback(x);
    noApplicationSql(x);
  });

  await check("Expired intent blocks application", async () => {
    const x = fixture({ intentExpired: true });
    const r = await submitRegistrationApplicationAtomic(args(x));

    assert.equal(r.status, "EXPIRED");
    assertRollback(x);
    noApplicationSql(x);
  });

  await check("RESERVED delivery blocks application", async () => {
    const x = fixture({ delivery: "RESERVED" });
    const r = await submitRegistrationApplicationAtomic(args(x));

    assert.equal(r.status, "DELIVERY_NOT_CONFIRMED");
    assertRollback(x);
    noApplicationSql(x);
  });

  await check("Duplicate application SQL 23505 rolls back", async () => {
    const x = fixture({ duplicateInsert: true });

    await assert.rejects(
      submitRegistrationApplicationAtomic(args(x)),
      error => error.code === "23505"
    );

    assertRollback(x);
  });

  await check("Business insert exception rolls back", async () => {
    const x = fixture({ insertError: true });

    await assert.rejects(
      submitRegistrationApplicationAtomic(args(x)),
      /MOCK_INSERT_FAILURE/
    );

    assertRollback(x);
  });

  await check("OTP consumption conflict rolls back application", async () => {
    const x = fixture({ otpConflict: true });

    await assert.rejects(
      submitRegistrationApplicationAtomic(args(x)),
      /OTP_CONSUMPTION_CONFLICT/
    );

    assertRollback(x);
  });

  await check("Intent consumption conflict rolls back all", async () => {
    const x = fixture({ intentConflict: true });

    await assert.rejects(
      submitRegistrationApplicationAtomic(args(x)),
      /INTENT_CONSUMPTION_CONFLICT/
    );

    assertRollback(x);
  });

  await check("Successful save exposes no secret material", async () => {
    const x = fixture();
    const r = await submitRegistrationApplicationAtomic(args(x));

    assert.equal(r.status, "PENDING");
    assert.equal(x.state.application, true);
    assert.equal(x.state.otpConsumed, true);
    assert.equal(x.state.intentConsumed, true);

    const response = JSON.stringify(r);

    assert.equal(
      response.includes(credential.bearerToken),
      false
    );
    assert.equal(
      response.includes(credential.tokenDigest),
      false
    );
    assert.equal(response.includes(tokenSecret), false);
    assert.equal(response.includes(rateSecret), false);
    assert.equal(x.calls.at(-1).sql, "COMMIT");
  });

  console.log("");
  console.log("TOTAL_TESTS=" + total);
  console.log("FAILED_TESTS=" + failed);
  console.log(
    "ADVERSARIAL_RESULT=" +
      (failed === 0 ? "PASS" : "FAIL")
  );

  if (failed > 0) {
    process.exitCode = 1;
  }
}

run().catch(error => {
  console.error("FAIL: " + error.message);
  process.exitCode = 1;
});