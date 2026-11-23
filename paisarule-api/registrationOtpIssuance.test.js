"use strict";

const assert = require("node:assert/strict");
const {
  issueRegistrationOtp
} = require("./registrationOtpIssuance");

const secret =
  "paisarule-offline-test-secret-" + "x".repeat(48);

const baseTime = 1_700_000_000_000;

const checks = [];
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log("PASS: " + name);
  } catch (error) {
    failed++;
    console.error("FAIL: " + name + " " + error.message);
  }
}

function fixture(existing = null, time = baseTime) {
  const state = {
    row: existing ? { ...existing } : null,
    time,
    calls: [],
    began: false,
    committed: false,
    rolledBack: false
  };

  const client = {
    async query(sql, params = []) {
      state.calls.push({ sql, params });

      if (sql === "BEGIN") {
        state.began = true;
        return { rows: [], rowCount: 0 };
      }

      if (sql === "COMMIT") {
        state.committed = true;
        return { rows: [], rowCount: 0 };
      }

      if (sql === "ROLLBACK") {
        state.rolledBack = true;
        return { rows: [], rowCount: 0 };
      }

      if (sql.includes("pg_advisory_xact_lock")) {
        assert.equal(params.length, 1);
        return { rows: [{ ok: true }], rowCount: 1 };
      }

      if (sql.includes("FOR UPDATE")) {
        return {
          rows: state.row
            ? [{
                ...state.row,
                database_now: new Date(state.time)
              }]
            : [],
          rowCount: state.row ? 1 : 0
        };
      }

      if (sql === "SELECT NOW() AS database_now") {
        return {
          rows: [{ database_now: new Date(state.time) }],
          rowCount: 1
        };
      }

      if (sql.includes("INSERT INTO paisarule_registration_otp")) {
        assert.equal(params.length, 4);
        assert.equal(params[0], "owner@gmail.com");
        assert.match(params[1], /^[0-9a-f-]{36}$/);
        assert.match(params[2], /^[a-f0-9]{32}$/);
        assert.match(params[3], /^[a-f0-9]{64}$/);

        state.row = {
          challenge_id: params[1],
          issued_at: new Date(state.time),
          expires_at: new Date(state.time + 600000),
          resend_after: new Date(state.time + 60000),
          failed_attempts: 0,
          locked_until: null,
          verified_at: null,
          consumed_at: null
        };

        return {
          rows: [{ challenge_id: params[1] }],
          rowCount: 1
        };
      }

      throw new Error("UNEXPECTED_SQL");
    }
  };

  return { client, state };
}

function existing(time = baseTime) {
  return {
    challenge_id: "11111111-1111-4111-8111-111111111111",
    issued_at: new Date(time),
    expires_at: new Date(time + 600000),
    resend_after: new Date(time + 60000),
    failed_attempts: 0,
    locked_until: null,
    verified_at: null,
    consumed_at: null
  };
}

async function request(x, email = "owner@gmail.com") {
  return issueRegistrationOtp({
    client: x.client,
    email,
    secret
  });
}

async function run() {
  await test("First request issues six-digit OTP", async () => {
    const x = fixture();
    const r = await request(x);

    assert.equal(r.status, "ISSUED");
    assert.match(r.otpCode, /^[0-9]{6}$/);
    assert.equal(r.expiresInSeconds, 600);
    assert.equal(r.resendAfterSeconds, 60);
    assert.equal(x.state.committed, true);
  });

  await test("Gmail normalized", async () => {
    const x = fixture();
    const r = await request(x, " OWNER@GMAIL.COM ");

    assert.equal(r.email, "owner@gmail.com");
  });

  await test("Cooldown rejects request at 59 seconds", async () => {
    const x = fixture(existing(), baseTime + 59000);
    const r = await request(x);

    assert.equal(r.status, "COOLDOWN");
    assert.equal(r.retryAfterSeconds, 1);
  });

  await test("Resend allowed at exactly 60 seconds", async () => {
    const x = fixture(existing(), baseTime + 60000);
    const r = await request(x);

    assert.equal(r.status, "ISSUED");
    assert.notEqual(
      r.challengeId,
      "11111111-1111-4111-8111-111111111111"
    );
  });

  await test("Fifth failure prevents issuance", async () => {
    const row = existing();
    row.failed_attempts = 5;
    row.locked_until = new Date(baseTime + 900000);

    const x = fixture(row, baseTime + 1000);
    const r = await request(x);

    assert.equal(r.status, "LOCKED");
    assert.equal(r.retryAfterSeconds, 899);
    assert.equal(
      x.state.calls.some(q =>
        q.sql.includes("INSERT INTO")
      ),
      false
    );
  });

  await test("Fresh OTP after 15-minute lock", async () => {
    const row = existing();
    row.failed_attempts = 5;
    row.locked_until = new Date(baseTime + 900000);

    const x = fixture(row, baseTime + 900000);
    const r = await request(x);

    assert.equal(r.status, "ISSUED");
    assert.equal(x.state.row.failed_attempts, 0);
    assert.equal(x.state.row.locked_until, null);
  });

  await test("Verified challenge cannot be replaced", async () => {
    const row = existing();
    row.verified_at = new Date(baseTime + 10000);

    const x = fixture(row, baseTime + 90000);
    const r = await request(x);

    assert.equal(r.status, "ALREADY_VERIFIED");
  });

  await test("Consumed challenge cannot be replaced", async () => {
    const row = existing();
    row.verified_at = new Date(baseTime + 10000);
    row.consumed_at = new Date(baseTime + 20000);

    const x = fixture(row, baseTime + 90000);
    const r = await request(x);

    assert.equal(r.status, "ALREADY_VERIFIED");
  });

  await test("Advisory lock precedes row lock", async () => {
    const x = fixture();
    await request(x);

    const statements = x.state.calls.map(q => q.sql);
    const advisory = statements.findIndex(
      s => s.includes("pg_advisory_xact_lock")
    );
    const rowLock = statements.findIndex(
      s => s.includes("FOR UPDATE")
    );

    assert.ok(advisory > 0);
    assert.ok(rowLock > advisory);
    assert.equal(statements[0], "BEGIN");
    assert.equal(statements.at(-1), "COMMIT");
  });

  await test("Plain OTP never sent in SQL parameters", async () => {
    const x = fixture();
    const r = await request(x);

    for (const call of x.state.calls) {
      assert.equal(
        call.params.some(value => value === r.otpCode),
        false
      );
    }
  });

  await test("Reject invalid Gmail", async () => {
    const x = fixture();
    const r = await request(x, "owner@example.com");

    assert.equal(r.status, "INVALID_GMAIL");
    assert.equal(x.state.calls.length, 0);
  });

  await test("Reject weak OTP secret", async () => {
    const x = fixture();

    await assert.rejects(
      issueRegistrationOtp({
        client: x.client,
        email: "owner@gmail.com",
        secret: "weak"
      })
    );

    assert.equal(x.state.calls.length, 0);
  });

  console.log("");
  console.log("TOTAL_TESTS=12");
  console.log("FAILED_TESTS=" + failed);
  console.log(
    "OTP_ISSUANCE_RESULT=" +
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