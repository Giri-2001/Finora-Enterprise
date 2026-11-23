"use strict";

const assert = require("node:assert/strict");
const { createRegistrationIntentCredential } =
  require("./registrationIntentAuth");
const { issueRegistrationOtpV2 } =
  require("./registrationOtpUnifiedV2");

const intentId = "11111111-1111-4111-8111-111111111111";
const otpSecret = "otp-test-" + "a".repeat(48);
const rateSecret = "rate-test-" + "b".repeat(48);
const now = 1800000000000;
const tokenSecret = "intent-integration-test-" + "x".repeat(48);

const authCredential = createRegistrationIntentCredential({
  registrationIntentId: intentId,
  email: "owner@gmail.com",
  tokenSecret
});

let total = 0;
let failed = 0;

function fixture({
  expired = true,
  rateLimited = false,
  failOtp = false,
  failReset = false,
  failRevoke = false,
  verified = false
} = {}) {
  const calls = [];
  let gmailKey = null;
  let pending = 2;
  let failures = 5;
  let newChallenge = null;
  let newRequest = null;
  let active = false;
  let staged = null;

  const existing = {
    registration_intent_id: intentId,
    email: "owner@gmail.com",
    failed_attempts: 5,
    locked_until: new Date(now - 1000),
    resend_after: new Date(now + 10000),
    revoked_at: null,
    verified_at: verified ? new Date(now - 1000) : null,
    consumed_at: null
  };

  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });

      if (sql === "BEGIN") {
        assert.equal(active, false);
        active = true;
        staged = {
          pending,
          failures,
          issued: false,
          eventReserved: false
        };
        return { rows: [], rowCount: 0 };
      }

      if (sql === "COMMIT") {
        assert.equal(active, true);
        pending = staged.pending;
        failures = staged.failures;
        active = false;
        return { rows: [], rowCount: 0 };
      }

      if (sql === "ROLLBACK") {
        assert.equal(active, true);
        staged = null;
        active = false;
        return { rows: [], rowCount: 0 };
      }

      assert.equal(active, true, "Query outside transaction");

      if (sql.includes("pg_advisory_xact_lock")) {
        return { rows: [], rowCount: 1 };
      }

      if (sql.includes(
        "INSERT INTO paisarule_registration_otp_gmail_security"
      )) {
        gmailKey = params[0];
        return { rows: [], rowCount: 0 };
      }

      if (/FROM\s+paisarule_registration_otp_gmail_security\s+WHERE\b/i.test(sql)) {
        return {
          rows: [{
            gmail_key: gmailKey,
            failed_attempts: staged.failures,
            locked_until: new Date(
              now + (expired ? -1000 : 900000)
            ),
            database_now: new Date(now)
          }],
          rowCount: 1
        };
      }

      if (/UPDATE\s+paisarule_registration_otp\s+SET\s+revoked_at/i.test(sql)) {
        if (failRevoke) {
          throw new Error("MOCK_REVOCATION_FAILURE");
        }

        const count = staged.pending;
        staged.pending = 0;

        return {
          rowCount: count,
          rows: Array.from({ length: count }, (_, i) => ({
            registration_intent_id: "pending-" + i
          }))
        };
      }

      if (/UPDATE\s+paisarule_registration_otp_gmail_security\s+SET/i.test(sql)) {
        if (failReset) {
          return { rows: [], rowCount: 0 };
        }

        staged.failures = 0;
        return {
          rows: [{ gmail_key: gmailKey }],
          rowCount: 1
        };
      }

      if (/FROM\s+paisarule_registration_intents\s+WHERE\b/i.test(sql)) {
        assert.deepEqual(params, [intentId, "owner@gmail.com"]);

        return {
          rows: [{
            registration_intent_id: intentId,
            email: "owner@gmail.com",
            token_digest: authCredential.tokenDigest,
            expires_at: new Date(now + 3600000),
            revoked_at: null,
            consumed_at: null,
            database_now: new Date(now)
          }],
          rowCount: 1
        };
      }

      if (/FROM\s+paisarule_registration_otp\s+WHERE\b/i.test(sql) &&
          sql.includes("FOR UPDATE")) {
        return {
          rows: [{
            ...existing,
            database_now: new Date(now)
          }],
          rowCount: 1
        };
      }

      if (sql.includes("COUNT(*) FILTER")) {
        return {
          rows: [{
            gmail_hour: rateLimited ? "5" : "0",
            gmail_day: "0",
            ip_hour: "0"
          }],
          rowCount: 1
        };
      }

      if (sql.includes("INSERT INTO paisarule_otp_request_events")) {
        newRequest = params[0];
        newChallenge = params[1];
        staged.eventReserved = true;

        return {
          rows: [{ request_id: newRequest }],
          rowCount: 1
        };
      }

      if (sql.includes("INSERT INTO paisarule_registration_otp (")) {
        if (failOtp) {
          throw new Error("MOCK_NEW_OTP_FAILURE");
        }

        assert.equal(params[0], intentId);
        assert.equal(params[1], "owner@gmail.com");
        assert.equal(params[2], newChallenge);
        assert.equal(params[3], newRequest);

        staged.issued = true;

        return {
          rows: [{
            request_id: newRequest,
            challenge_id: newChallenge
          }],
          rowCount: 1
        };
      }

      throw new Error("UNEXPECTED_SQL");
    }
  };

  return {
    client,
    calls,
    get pending() { return pending; },
    get failures() { return failures; },
    get transactionActive() { return active; }
  };
}

function args(x) {
  return {
    client: x.client,
    registrationIntentId: intentId,
    email: "owner@gmail.com",
    trustedIp: "203.0.113.10",
    otpSecret,
    rateSecret,
    bearerToken: authCredential.bearerToken,
    tokenSecret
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

function assertRolledBack(x) {
  assert.equal(x.calls.at(-1).sql, "ROLLBACK");
  assert.equal(x.calls.some(c => c.sql === "COMMIT"), false);
  assert.equal(x.pending, 2);
  assert.equal(x.failures, 5);
  assert.equal(x.transactionActive, false);
}

async function run() {
  await check("Expired lock recovery commits", async () => {
    const x = fixture();
    const result = await issueRegistrationOtpV2(args(x));

    assert.equal(result.status, "ISSUED");
    assert.match(result.otpCode, /^[0-9]{6}$/);
    assert.equal(x.calls.at(-1).sql, "COMMIT");
    assert.equal(x.pending, 0);
    assert.equal(x.failures, 0);
  });

  await check("Revocation before reset and new challenge", async () => {
    const x = fixture();
    await issueRegistrationOtpV2(args(x));

    const statements = x.calls.map(c => c.sql);

    const revoke = statements.findIndex(s =>
      /UPDATE\s+paisarule_registration_otp\s+SET\s+revoked_at/i.test(s)
    );

    const reset = statements.findIndex(s =>
      /UPDATE\s+paisarule_registration_otp_gmail_security\s+SET/i.test(s)
    );

    const issue = statements.findIndex(s =>
      s.includes("INSERT INTO paisarule_registration_otp (")
    );

    assert.ok(revoke >= 0);
    assert.ok(reset > revoke);
    assert.ok(issue > reset);
  });

  await check("Only one transaction commits", async () => {
    const x = fixture();
    await issueRegistrationOtpV2(args(x));

    assert.equal(
      x.calls.filter(c => c.sql === "BEGIN").length, 1
    );
    assert.equal(
      x.calls.filter(c => c.sql === "COMMIT").length, 1
    );
    assert.equal(
      x.calls.filter(c => c.sql === "ROLLBACK").length, 0
    );
  });

  await check("Fresh OTP SQL clears revoked marker", async () => {
    const x = fixture();
    await issueRegistrationOtpV2(args(x));

    const statement = x.calls.find(c =>
      c.sql.includes("INSERT INTO paisarule_registration_otp (")
    );

    assert.ok(statement.sql.includes("revoked_at = NULL"));
  });

  await check("Active lock blocks without writes", async () => {
    const x = fixture({ expired: false });
    const result = await issueRegistrationOtpV2(args(x));

    assert.equal(result.status, "LOCKED");
    assertRolledBack(x);

    assert.equal(
      x.calls.some(c =>
        /UPDATE\s+paisarule_registration_otp\s+SET\s+revoked_at/i.test(c.sql)
      ),
      false
    );
  });

  await check("Rate-limit denial rolls back all", async () => {
    const x = fixture({ rateLimited: true });
    const result = await issueRegistrationOtpV2(args(x));

    assert.equal(result.status, "GMAIL_HOURLY_LIMIT");
    assertRolledBack(x);
  });

  await check("New OTP write error rolls back all", async () => {
    const x = fixture({ failOtp: true });

    await assert.rejects(
      issueRegistrationOtpV2(args(x)),
      /MOCK_NEW_OTP_FAILURE/
    );

    assertRolledBack(x);
  });

  await check("Gmail reset conflict rolls back all", async () => {
    const x = fixture({ failReset: true });

    await assert.rejects(
      issueRegistrationOtpV2(args(x)),
      /GMAIL_RECOVERY_RESET_CONFLICT/
    );

    assertRolledBack(x);
  });

  await check("Revocation failure rolls back all", async () => {
    const x = fixture({ failRevoke: true });

    await assert.rejects(
      issueRegistrationOtpV2(args(x)),
      /MOCK_REVOCATION_FAILURE/
    );

    assertRolledBack(x);
  });

  await check("Verified intent cannot be overwritten", async () => {
    const x = fixture({ verified: true });
    const result = await issueRegistrationOtpV2(args(x));

    assert.equal(result.status, "ALREADY_VERIFIED");
    assertRolledBack(x);
  });

  await check("Unauthorized intent blocks OTP operations", async () => {
    const x = fixture();

    const result = await issueRegistrationOtpV2({
      ...args(x),
      bearerToken: "f".repeat(64)
    });

    assert.equal(result.status, "UNAUTHORIZED");
    assert.equal(x.calls.at(-1).sql, "ROLLBACK");

    const unauthorizedOtpWrite = x.calls.some(c =>
      c.sql.includes(
        "INSERT INTO paisarule_registration_otp ("
      )
    );

    const unauthorizedRecovery = x.calls.some(c =>
      /UPDATE\s+paisarule_registration_otp\s+SET\s+revoked_at/i.test(c.sql)
    );

    assert.equal(unauthorizedOtpWrite, false);
    assert.equal(unauthorizedRecovery, false);
  });

  console.log("");
  console.log("TOTAL_TESTS=" + total);
  console.log("FAILED_TESTS=" + failed);
  console.log(
    "RECOVERY_INTEGRATION_RESULT=" +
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