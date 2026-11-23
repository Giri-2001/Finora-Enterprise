"use strict";

const assert = require("node:assert/strict");
const { createOtp } = require("./registrationOtpCore");
const {
  LOCK_DURATION_MINUTES,
  verifyRegistrationOtp
} = require("./registrationOtpVerification");

const secret = "paisarule-test-secret-" + "x".repeat(48);
const issued = 1_000_000_000;
const challengeId = "11111111-1111-4111-8111-111111111111";

let total = 0;
let failed = 0;

function fixture() {
  const otp = createOtp({
    email: "owner@gmail.com",
    secret,
    now: issued
  });

  const row = {
    email: otp.record.email,
    challenge_id: challengeId,
    otp_salt: otp.record.salt,
    otp_digest: otp.record.codeDigest,
    issued_at: new Date(otp.record.issuedAt),
    expires_at: new Date(otp.record.expiresAt),
    resend_after: new Date(otp.record.resendAfter),
    failed_attempts: 0,
    locked_until: null,
    verified_at: null,
    consumed_at: null,
    database_now: new Date(issued + 1000)
  };

  const queries = [];

  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });

      if (sql === "BEGIN" ||
          sql === "COMMIT" ||
          sql === "ROLLBACK") {
        return { rowCount: 0, rows: [] };
      }

      if (sql.includes("FOR UPDATE")) {
        return { rowCount: 1, rows: [{ ...row }] };
      }

      if (sql.includes("SET verified_at")) {
        row.verified_at = new Date(row.database_now);
        return {
          rowCount: 1,
          rows: [{ challenge_id: challengeId }]
        };
      }

      if (sql.includes("SET failed_attempts")) {
        assert.equal(params[3], row.failed_attempts);
        row.failed_attempts = params[1];

        if (row.failed_attempts === 5) {
          row.locked_until = new Date(
            row.database_now.getTime() + 900000
          );
        }

        return {
          rowCount: 1,
          rows: [{ failed_attempts: row.failed_attempts }]
        };
      }

      throw new Error("UNEXPECTED_SQL");
    }
  };

  return { otp, row, client, queries };
}

async function check(name, fn) {
  total++;

  try {
    await fn();
    console.log("PASS: " + name);
  } catch (error) {
    failed++;
    console.error("FAIL: " + name);
    console.error(error.message);
  }
}

async function run() {
  await check("15-minute lock constant", async () => {
    assert.equal(LOCK_DURATION_MINUTES, 15);
  });

  await check("Correct OTP commits verified state", async () => {
    const x = fixture();

    const result = await verifyRegistrationOtp({
      client: x.client,
      email: "OWNER@gmail.com",
      challengeId,
      code: x.otp.code,
      secret
    });

    assert.equal(result.status, "VERIFIED");
    assert.ok(x.row.verified_at);
    assert.equal(x.queries[0].sql, "BEGIN");
    assert.equal(x.queries.at(-1).sql, "COMMIT");
  });

  await check("Verified OTP cannot be reused", async () => {
    const x = fixture();

    const args = {
      client: x.client,
      email: x.row.email,
      challengeId,
      code: x.otp.code,
      secret
    };

    assert.equal(
      (await verifyRegistrationOtp(args)).status,
      "VERIFIED"
    );

    assert.equal(
      (await verifyRegistrationOtp(args)).status,
      "ALREADY_USED"
    );
  });

  await check("Incorrect OTP persists attempt count", async () => {
    const x = fixture();

    const result = await verifyRegistrationOtp({
      client: x.client,
      email: x.row.email,
      challengeId,
      code: "INVALID",
      secret
    });

    assert.equal(result.status, "INCORRECT");
    assert.equal(result.remainingAttempts, 4);
    assert.equal(x.row.failed_attempts, 1);
  });

  await check("Fifth wrong attempt triggers lock", async () => {
    const x = fixture();

    for (let i = 0; i < 5; i++) {
      const result = await verifyRegistrationOtp({
        client: x.client,
        email: x.row.email,
        challengeId,
        code: "INVALID",
        secret
      });

      if (i === 4) {
        assert.equal(result.status, "LOCKED");
      }
    }

    assert.equal(x.row.failed_attempts, 5);
    assert.equal(
      x.row.locked_until.getTime() -
        x.row.database_now.getTime(),
      900000
    );

    const blocked = await verifyRegistrationOtp({
      client: x.client,
      email: x.row.email,
      challengeId,
      code: x.otp.code,
      secret
    });

    assert.equal(blocked.status, "LOCKED");
    assert.ok(blocked.retryAfterSeconds > 0);
  });

  await check("Expired lock requires new OTP", async () => {
    const x = fixture();

    x.row.failed_attempts = 5;
    x.row.locked_until = new Date(issued + 900000);
    x.row.database_now = new Date(issued + 901000);

    const result = await verifyRegistrationOtp({
      client: x.client,
      email: x.row.email,
      challengeId,
      code: x.otp.code,
      secret
    });

    assert.equal(result.status, "NEW_OTP_REQUIRED");
  });

  await check("Expired OTP rejected", async () => {
    const x = fixture();

    x.row.database_now = new Date(issued + 600000);

    const result = await verifyRegistrationOtp({
      client: x.client,
      email: x.row.email,
      challengeId,
      code: x.otp.code,
      secret
    });

    assert.equal(result.status, "EXPIRED");
  });

  await check("Challenge mismatch cannot verify", async () => {
    const x = fixture();

    const result = await verifyRegistrationOtp({
      client: x.client,
      email: x.row.email,
      challengeId: "22222222-2222-4222-8222-222222222222",
      code: x.otp.code,
      secret
    });

    assert.equal(result.status, "INVALID_CHALLENGE");
    assert.equal(x.row.verified_at, null);
  });

  await check("SQL uses row lock and parameters", async () => {
    const x = fixture();

    await verifyRegistrationOtp({
      client: x.client,
      email: x.row.email,
      challengeId,
      code: x.otp.code,
      secret
    });

    assert.ok(x.queries.some(
      (query) => query.sql.includes("FOR UPDATE")
    ));

    assert.ok(x.queries.some(
      (query) => query.sql.includes("NOW()")
    ));

    assert.ok(x.queries.every(
      (query) => !query.sql.includes(x.otp.code)
    ));
  });

  console.log("");
  console.log("TOTAL_TESTS=" + total);
  console.log("FAILED_TESTS=" + failed);
  console.log(
    "ATOMIC_OTP_RESULT=" + (failed === 0 ? "PASS" : "FAIL")
  );

  if (failed > 0) {
    process.exitCode = 1;
  }
}

run().catch((error) => {
  console.error("FAIL: Test runner", error.message);
  process.exitCode = 1;
});