"use strict";

const assert = require("node:assert/strict");

const {
  MAX_FAILURES,
  LOCK_SECONDS,
  lockGmailOtpSecurity,
  recordGmailOtpFailure
} = require("./registrationOtpGmailLock");

const secret = "rate-lock-test-" + "x".repeat(48);
const now = 1800000000000;

let total = 0;
let failed = 0;

function fixture() {
  const calls = [];

  let row = null;
  let failUpdate = false;

  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });

      if (sql.includes("pg_advisory_xact_lock")) {
        return { rows: [], rowCount: 1 };
      }

      if (sql.includes(
        "INSERT INTO paisarule_registration_otp_gmail_security"
      )) {
        if (!row) {
          row = {
            gmail_key: params[0],
            failed_attempts: 0,
            locked_until: null
          };
        }

        return { rows: [], rowCount: 1 };
      }

      if (sql.includes("FOR UPDATE")) {
        return {
          rows: [{
            ...row,
            database_now: new Date(now)
          }],
          rowCount: 1
        };
      }

      if (sql.includes(
        "UPDATE paisarule_registration_otp_gmail_security"
      )) {
        if (failUpdate) {
          return { rows: [], rowCount: 0 };
        }

        assert.equal(params[2], row.failed_attempts);

        row.failed_attempts = params[1];

        if (row.failed_attempts === 5) {
          row.locked_until = new Date(now + 900000);
        }

        return {
          rows: [{
            failed_attempts: row.failed_attempts,
            locked_until: row.locked_until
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
    get row() { return row; },
    failNextUpdate() { failUpdate = true; }
  };
}

async function read(x, email = "owner@gmail.com") {
  return lockGmailOtpSecurity({
    client: x.client,
    email,
    rateSecret: secret
  });
}

async function wrong(x, intent) {
  // Two different intents share the SAME Gmail row.
  // Intent is used here to simulate distinct callers.
  assert.ok(intent);

  const state = await read(x);

  if (state.status !== "READY") {
    return state;
  }

  return recordGmailOtpFailure({
    client: x.client,
    state
  });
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
  await check("Five failures maximum", async () => {
    assert.equal(MAX_FAILURES, 5);
  });

  await check("Fifteen-minute lock duration", async () => {
    assert.equal(LOCK_SECONDS, 900);
  });

  await check("First Gmail security row created", async () => {
    const x = fixture();
    const state = await read(x);

    assert.equal(state.status, "READY");
    assert.equal(state.failures, 0);
    assert.match(state.gmailKey, /^[a-f0-9]{64}$/);
  });

  await check("Intent A three wrong attempts", async () => {
    const x = fixture();

    await wrong(x, "intent-A");
    await wrong(x, "intent-A");
    const r = await wrong(x, "intent-A");

    assert.equal(r.status, "INCORRECT");
    assert.equal(r.failures, 3);
    assert.equal(x.row.failed_attempts, 3);
  });

  await check("Intent A 3 + Intent B 2 locks Gmail", async () => {
    const x = fixture();

    for (let i = 0; i < 3; i++) {
      await wrong(x, "intent-A");
    }

    const fourth = await wrong(x, "intent-B");
    const fifth = await wrong(x, "intent-B");

    assert.equal(fourth.remainingAttempts, 1);
    assert.equal(fifth.status, "LOCKED");
    assert.equal(fifth.failures, 5);
    assert.equal(fifth.lockSeconds, 900);

    assert.equal(
      x.row.locked_until.getTime() - now,
      900000
    );
  });

  await check("Correct OTP blocked during lock", async () => {
    const x = fixture();

    for (let i = 0; i < 5; i++) {
      await wrong(x, "intent-A");
    }

    const state = await read(x);

    assert.equal(state.status, "LOCKED");
    assert.equal(state.retryAfterSeconds, 900);
  });

  await check("Expired lock needs fresh challenge", async () => {
    const x = fixture();

    for (let i = 0; i < 5; i++) {
      await wrong(x, "intent-A");
    }

    x.row.locked_until = new Date(now - 1);

    const state = await read(x);

    assert.equal(state.status, "NEW_CHALLENGE_REQUIRED");
    assert.equal(x.row.failed_attempts, 5);
  });

  await check("Gmail normalization shares identity", async () => {
    const x = fixture();

    const a = await read(x, "OWNER@GMAIL.COM");
    const b = await read(x, " owner@gmail.com ");

    assert.equal(a.gmailKey, b.gmailKey);
  });

  await check("Advisory lock precedes row lock", async () => {
    const x = fixture();

    await read(x);

    assert.ok(
      x.calls[0].sql.includes("927451")
    );

    assert.ok(
      x.calls[1].sql.includes("ON CONFLICT")
    );

    assert.ok(
      x.calls[2].sql.includes("FOR UPDATE")
    );
  });

  await check("No raw Gmail in security table writes", async () => {
    const x = fixture();

    await read(x);

    const inserts = x.calls.filter(c =>
      c.sql.includes(
        "INSERT INTO paisarule_registration_otp_gmail_security"
      )
    );

    assert.equal(inserts.length, 1);
    assert.match(inserts[0].params[0], /^[a-f0-9]{64}$/);
    assert.equal(
      JSON.stringify(inserts[0].params).includes("@gmail.com"),
      false
    );
  });

  await check("Update conflict rejects safely", async () => {
    const x = fixture();
    const state = await read(x);

    x.failNextUpdate();

    await assert.rejects(
      recordGmailOtpFailure({
        client: x.client,
        state
      }),
      /GMAIL_SECURITY_UPDATE_CONFLICT/
    );
  });

  await check("Caller owns transaction boundaries", async () => {
    const x = fixture();

    const state = await read(x);

    await recordGmailOtpFailure({
      client: x.client,
      state
    });

    assert.equal(
      x.calls.some(c =>
        c.sql === "BEGIN" ||
        c.sql === "COMMIT" ||
        c.sql === "ROLLBACK"
      ),
      false
    );
  });

  await check("Invalid Gmail rejected before query", async () => {
    const x = fixture();

    const result = await read(x, "owner@example.com");

    assert.equal(result.status, "INVALID_GMAIL");
    assert.equal(x.calls.length, 0);
  });

  await check("Weak secret rejected before query", async () => {
    const x = fixture();

    await assert.rejects(
      lockGmailOtpSecurity({
        client: x.client,
        email: "owner@gmail.com",
        rateSecret: "weak"
      }),
      /RATE_SECRET_NOT_CONFIGURED/
    );

    assert.equal(x.calls.length, 0);
  });

  console.log("");
  console.log("TOTAL_TESTS=" + total);
  console.log("FAILED_TESTS=" + failed);
  console.log(
    "GMAIL_LOCK_ENGINE_RESULT=" +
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