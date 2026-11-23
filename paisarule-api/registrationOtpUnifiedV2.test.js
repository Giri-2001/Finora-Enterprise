"use strict";

const assert = require("node:assert/strict");
const { createRegistrationIntentCredential } =
  require("./registrationIntentAuth");
const { issueRegistrationOtpV2 } =
  require("./registrationOtpUnifiedV2");

const otpSecret = "otp-test-" + "a".repeat(48);
const rateSecret = "rate-test-" + "b".repeat(48);
const intentId = "11111111-1111-4111-8111-111111111111";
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
  failures = 0,
  globalLock = null,
  existing = null,
  gmailHour = 0,
  ipHour = 0,
  failOtpWrite = false
} = {}) {
  const calls = [];
  let gmailKey = null;
  let requestId = null;
  let challengeId = null;

  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });

      if (sql === "BEGIN" || sql === "COMMIT" ||
          sql === "ROLLBACK") {
        return { rows: [], rowCount: 0 };
      }

      if (sql.includes("pg_advisory_xact_lock")) {
        return { rows: [], rowCount: 1 };
      }

      if (sql.includes(
        "INSERT INTO paisarule_registration_otp_gmail_security"
      )) {
        gmailKey = params[0];
        return { rows: [], rowCount: 1 };
      }

      if (sql.includes(
        "FROM paisarule_registration_otp_gmail_security"
      )) {
        return {
          rows: [{
            gmail_key: gmailKey,
            failed_attempts: failures,
            locked_until: globalLock,
            database_now: new Date(now)
          }],
          rowCount: 1
        };
      }

      // Exact table boundary: does not match
      // paisarule_registration_otp_gmail_security.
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
          rows: existing ? [{
            ...existing,
            database_now: new Date(now)
          }] : [],
          rowCount: existing ? 1 : 0
        };
      }

      if (sql === "SELECT NOW() AS database_now") {
        return {
          rows: [{ database_now: new Date(now) }],
          rowCount: 1
        };
      }

      if (/UPDATE\s+paisarule_registration_otp\s+SET revoked_at/i.test(sql)) {
        return { rows: [], rowCount: 0 };
      }

      if (/UPDATE\s+paisarule_registration_otp_gmail_security\s+SET/i.test(sql)) {
        return {
          rows: [{ gmail_key: gmailKey }],
          rowCount: 1
        };
      }

      if (sql.includes("COUNT(*) FILTER")) {
        return {
          rows: [{
            gmail_hour: String(gmailHour),
            gmail_day: "0",
            ip_hour: String(ipHour)
          }],
          rowCount: 1
        };
      }

      if (sql.includes(
        "INSERT INTO paisarule_otp_request_events"
      )) {
        requestId = params[0];
        challengeId = params[1];

        return {
          rows: [{ request_id: requestId }],
          rowCount: 1
        };
      }

      if (sql.includes(
        "INSERT INTO paisarule_registration_otp ("
      )) {
        if (failOtpWrite) {
          throw new Error("MOCK_OTP_WRITE_FAIL");
        }

        assert.equal(params[0], intentId);
        assert.equal(params[1], "owner@gmail.com");
        assert.equal(params[2], challengeId);
        assert.equal(params[3], requestId);

        return {
          rows: [{
            challenge_id: challengeId,
            request_id: requestId
          }],
          rowCount: 1
        };
      }

      throw new Error("UNEXPECTED_SQL");
    }
  };

  return { client, calls };
}

function args(x) {
  return {
    client: x.client,
    registrationIntentId: intentId,
    email: "OWNER@gmail.com",
    trustedIp: "203.0.113.10",
    otpSecret,
    rateSecret,
    bearerToken: authCredential.bearerToken,
    tokenSecret
  };
}

function existingIntent(overrides = {}) {
  return {
    registration_intent_id: intentId,
    email: "owner@gmail.com",
    challenge_id: "33333333-3333-4333-8333-333333333333",
    resend_after: new Date(now - 1000),
    failed_attempts: 0,
    locked_until: null,
    verified_at: null,
    consumed_at: null,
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

async function run() {
  await check("New intent issues linked OTP", async () => {
    const x = fixture();
    const r = await issueRegistrationOtpV2(args(x));

    assert.equal(r.status, "ISSUED");
    assert.equal(r.registrationIntentId, intentId);
    assert.match(r.otpCode, /^[0-9]{6}$/);
    assert.equal(x.calls.at(-1).sql, "COMMIT");
  });

  await check("One BEGIN and one COMMIT", async () => {
    const x = fixture();
    await issueRegistrationOtpV2(args(x));

    assert.equal(x.calls.filter(c => c.sql === "BEGIN").length, 1);
    assert.equal(x.calls.filter(c => c.sql === "COMMIT").length, 1);
  });

  await check("Gmail security lock precedes exact OTP table", async () => {
    const x = fixture();
    await issueRegistrationOtpV2(args(x));

    const statements = x.calls.map(c => c.sql);

    const security = statements.findIndex(s =>
      /FROM\s+paisarule_registration_otp_gmail_security\s+WHERE\b/i.test(s) &&
      /FOR UPDATE/i.test(s)
    );

    const otp = statements.findIndex(s =>
      /FROM\s+paisarule_registration_otp\s+WHERE\b/i.test(s) &&
      /FOR UPDATE/i.test(s)
    );

    assert.ok(security >= 0, "Security row lock missing");
    assert.ok(otp > security, "OTP row must lock after security row");
  });

  await check("Cross-intent active lock blocks issuance", async () => {
    const x = fixture({
      failures: 5,
      globalLock: new Date(now + 900000)
    });

    const r = await issueRegistrationOtpV2(args(x));

    assert.equal(r.status, "LOCKED");
    assert.equal(r.retryAfterSeconds, 900);
    assert.equal(x.calls.at(-1).sql, "ROLLBACK");
  });

  await check("Expired lock issues new OTP and commits", async () => {
    const x = fixture({
      failures: 5,
      globalLock: new Date(now - 1000)
    });

    const r = await issueRegistrationOtpV2(args(x));

    assert.equal(r.status, "ISSUED");
    assert.match(r.otpCode, /^[0-9]{6}$/);
    assert.equal(x.calls.at(-1).sql, "COMMIT");
  });

  await check("Verified intent cannot resend", async () => {
    const x = fixture({
      existing: existingIntent({
        verified_at: new Date(now - 1000)
      })
    });

    const r = await issueRegistrationOtpV2(args(x));

    assert.equal(r.status, "ALREADY_VERIFIED");
  });

  await check("Resend cooldown enforced", async () => {
    const x = fixture({
      existing: existingIntent({
        resend_after: new Date(now + 30000)
      })
    });

    const r = await issueRegistrationOtpV2(args(x));

    assert.equal(r.status, "COOLDOWN");
  });

  await check("Rate-limit denial rolls back", async () => {
    const x = fixture({ gmailHour: 5 });

    const r = await issueRegistrationOtpV2(args(x));

    assert.equal(r.status, "GMAIL_HOURLY_LIMIT");
    assert.equal(x.calls.at(-1).sql, "ROLLBACK");
    assert.equal(
      x.calls.some(c =>
        c.sql.includes("INSERT INTO paisarule_registration_otp (")
      ),
      false
    );
  });

  await check("OTP write failure rolls back", async () => {
    const x = fixture({ failOtpWrite: true });

    await assert.rejects(
      issueRegistrationOtpV2(args(x)),
      /MOCK_OTP_WRITE_FAIL/
    );

    assert.equal(x.calls.at(-1).sql, "ROLLBACK");
    assert.equal(x.calls.some(c => c.sql === "COMMIT"), false);
  });

  await check("Intent email mismatch rejected", async () => {
    const x = fixture({
      existing: existingIntent({
        email: "different@gmail.com"
      })
    });

    const r = await issueRegistrationOtpV2(args(x));

    assert.equal(r.status, "INTENT_EMAIL_MISMATCH");
    assert.equal(x.calls.at(-1).sql, "ROLLBACK");
  });

  await check("Invalid intent rejected before BEGIN", async () => {
    const x = fixture();

    const r = await issueRegistrationOtpV2({
      ...args(x),
      registrationIntentId: "invalid"
    });

    assert.equal(r.status, "INVALID_REQUEST");
    assert.equal(x.calls.length, 0);
  });

  await check("OTP never enters SQL parameters", async () => {
    const x = fixture();
    const r = await issueRegistrationOtpV2(args(x));

    assert.equal(
      x.calls.some(c => c.params.some(p => p === r.otpCode)),
      false
    );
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
    "UNIFIED_V2_RESULT=" + (failed === 0 ? "PASS" : "FAIL")
  );

  if (failed > 0) process.exitCode = 1;
}

run().catch(error => {
  console.error("FAIL: Test runner " + error.message);
  process.exitCode = 1;
});