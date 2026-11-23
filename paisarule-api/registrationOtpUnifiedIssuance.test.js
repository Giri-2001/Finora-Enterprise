"use strict";

const assert = require("node:assert/strict");
const {
  issueUnifiedRegistrationOtp,
  keyedIdentifier
} = require("./registrationOtpUnifiedIssuance");

const otpSecret = "otp-test-" + "a".repeat(48);
const rateSecret = "rate-test-" + "b".repeat(48);
const now = 1800000000000;

let total = 0;
let failed = 0;

function fixture({
  existing = null,
  gmailHour = 0,
  gmailDay = 0,
  ipHour = 0,
  failure = ""
} = {}) {
  const calls = [];
  let reservationId = null;
  let challengeId = null;

  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });

      if (failure === "RATE" &&
          sql.includes("COUNT(*) FILTER")) {
        throw new Error("MOCK_RATE_FAILURE");
      }

      if (failure === "OTP" &&
          sql.includes("INSERT INTO paisarule_registration_otp")) {
        throw new Error("MOCK_OTP_FAILURE");
      }

      if (sql === "BEGIN" || sql === "COMMIT" ||
          sql === "ROLLBACK") {
        return { rows: [], rowCount: 0 };
      }

      if (sql.includes("pg_advisory_xact_lock")) {
        return { rows: [], rowCount: 1 };
      }

      if (sql.includes("FOR UPDATE")) {
        return {
          rows: existing
            ? [{ ...existing, database_now: new Date(now) }]
            : [],
          rowCount: existing ? 1 : 0
        };
      }

      if (sql === "SELECT NOW() AS database_now") {
        return {
          rows: [{ database_now: new Date(now) }],
          rowCount: 1
        };
      }

      if (sql.includes("COUNT(*) FILTER")) {
        return {
          rows: [{
            gmail_hour: String(gmailHour),
            gmail_day: String(gmailDay),
            ip_hour: String(ipHour)
          }],
          rowCount: 1
        };
      }

      if (sql.includes(
        "INSERT INTO paisarule_otp_request_events"
      )) {
        reservationId = params[0];
        return {
          rows: [{ request_id: params[0] }],
          rowCount: 1
        };
      }

      if (sql.includes(
        "INSERT INTO paisarule_registration_otp"
      )) {
        challengeId = params[1];
        return {
          rows: [{ challenge_id: params[1] }],
          rowCount: 1
        };
      }

      throw new Error("UNEXPECTED_SQL");
    }
  };

  return {
    client,
    calls,
    get reservationId() { return reservationId; },
    get challengeId() { return challengeId; }
  };
}

function args(x) {
  return {
    client: x.client,
    email: "OWNER@gmail.com",
    trustedIp: "203.0.113.10",
    otpSecret,
    rateSecret
  };
}

function current({
  attempts = 0,
  lockedUntil = null,
  resendAfter = now - 1000,
  verified = false
} = {}) {
  return {
    challenge_id: "11111111-1111-4111-8111-111111111111",
    failed_attempts: attempts,
    locked_until: lockedUntil,
    resend_after: new Date(resendAfter),
    verified_at: verified ? new Date(now - 1000) : null,
    consumed_at: null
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
  await check("First OTP and reservation commit together", async () => {
    const x = fixture();
    const result = await issueUnifiedRegistrationOtp(args(x));

    assert.equal(result.status, "ISSUED");
    assert.match(result.otpCode, /^[0-9]{6}$/);
    assert.equal(result.requestId, x.reservationId);
    assert.equal(result.challengeId, x.challengeId);
    assert.equal(x.calls[0].sql, "BEGIN");
    assert.equal(x.calls.at(-1).sql, "COMMIT");
  });

  await check("Single transaction BEGIN and COMMIT", async () => {
    const x = fixture();
    await issueUnifiedRegistrationOtp(args(x));

    assert.equal(x.calls.filter(c => c.sql === "BEGIN").length, 1);
    assert.equal(x.calls.filter(c => c.sql === "COMMIT").length, 1);
  });

  await check("Lock ordering is consistent", async () => {
    const x = fixture();
    await issueUnifiedRegistrationOtp(args(x));

    const statements = x.calls.map(c => c.sql);

    const first = statements.findIndex(
      s => s.includes("927451")
    );
    const second = statements.findIndex(
      s => s.includes("927452")
    );
    const third = statements.findIndex(
      s => s.includes("927453")
    );

    assert.ok(first > 0);
    assert.ok(second > first);
    assert.ok(third > second);
  });

  await check("Gmail rate limit prevents OTP issuance", async () => {
    const x = fixture({ gmailHour: 5 });
    const result = await issueUnifiedRegistrationOtp(args(x));

    assert.equal(result.status, "GMAIL_HOURLY_LIMIT");
    assert.equal(x.challengeId, null);
    assert.equal(x.calls.at(-1).sql, "ROLLBACK");
  });

  await check("IP limit prevents OTP issuance", async () => {
    const x = fixture({ ipHour: 20 });
    const result = await issueUnifiedRegistrationOtp(args(x));

    assert.equal(result.status, "IP_HOURLY_LIMIT");
    assert.equal(x.challengeId, null);
  });

  await check("Cooldown prevents reservation", async () => {
    const x = fixture({
      existing: current({ resendAfter: now + 50000 })
    });

    const result = await issueUnifiedRegistrationOtp(args(x));

    assert.equal(result.status, "COOLDOWN");
    assert.equal(x.reservationId, null);
  });

  await check("15-minute lock prevents reservation", async () => {
    const x = fixture({
      existing: current({
        attempts: 5,
        lockedUntil: new Date(now + 900000)
      })
    });

    const result = await issueUnifiedRegistrationOtp(args(x));

    assert.equal(result.status, "LOCKED");
    assert.equal(result.retryAfterSeconds, 900);
    assert.equal(x.reservationId, null);
  });

  await check("Expired lock allows fresh challenge", async () => {
    const x = fixture({
      existing: current({
        attempts: 5,
        lockedUntil: new Date(now - 1000)
      })
    });

    const result = await issueUnifiedRegistrationOtp(args(x));

    assert.equal(result.status, "ISSUED");
  });

  await check("Verified OTP cannot be replaced", async () => {
    const x = fixture({
      existing: current({ verified: true })
    });

    const result = await issueUnifiedRegistrationOtp(args(x));

    assert.equal(result.status, "ALREADY_VERIFIED");
    assert.equal(x.reservationId, null);
  });

  await check("OTP write failure rolls back reservation", async () => {
    const x = fixture({ failure: "OTP" });

    await assert.rejects(
      issueUnifiedRegistrationOtp(args(x)),
      /MOCK_OTP_FAILURE/
    );

    assert.ok(x.reservationId);
    assert.equal(x.calls.at(-1).sql, "ROLLBACK");
    assert.equal(
      x.calls.some(c => c.sql === "COMMIT"),
      false
    );
  });

  await check("Rate query failure rolls back transaction", async () => {
    const x = fixture({ failure: "RATE" });

    await assert.rejects(
      issueUnifiedRegistrationOtp(args(x)),
      /MOCK_RATE_FAILURE/
    );

    assert.equal(x.calls.at(-1).sql, "ROLLBACK");
    assert.equal(x.challengeId, null);
  });

  await check("Rate keys are deterministic and scoped", async () => {
    const a = keyedIdentifier(
      rateSecret, "gmail", "owner@gmail.com"
    );
    const b = keyedIdentifier(
      rateSecret, "gmail", "owner@gmail.com"
    );
    const c = keyedIdentifier(
      rateSecret, "ip", "owner@gmail.com"
    );

    assert.equal(a, b);
    assert.notEqual(a, c);
    assert.match(a, /^[a-f0-9]{64}$/);
  });

  await check("No raw email or IP in rate SQL", async () => {
    const x = fixture();
    await issueUnifiedRegistrationOtp(args(x));

    const rateStatements = x.calls.filter(c =>
      c.sql.includes("paisarule_otp_request_events") ||
      c.sql.includes("927452") ||
      c.sql.includes("927453")
    );

    for (const call of rateStatements) {
      const joined = JSON.stringify(call.params);
      assert.equal(joined.includes("@gmail.com"), false);
      assert.equal(joined.includes("203.0.113.10"), false);
    }
  });

  await check("Invalid input cannot start transaction", async () => {
    const x = fixture();

    const result = await issueUnifiedRegistrationOtp({
      ...args(x),
      email: "owner@example.com"
    });

    assert.equal(result.status, "INVALID_GMAIL");
    assert.equal(x.calls.length, 0);
  });

  console.log("");
  console.log("TOTAL_TESTS=" + total);
  console.log("FAILED_TESTS=" + failed);
  console.log(
    "UNIFIED_OTP_RESULT=" +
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