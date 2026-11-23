"use strict";

const assert = require("node:assert/strict");

const { keyedIdentifier } =
  require("./registrationOtpUnifiedIssuance");

const { recoverExpiredGmailLock } =
  require("./registrationOtpLockRecovery");

const secret = "recovery-test-" + "x".repeat(48);
const gmail = "owner@gmail.com";
const gmailKey = keyedIdentifier(secret, "gmail", gmail);

let total = 0;
let failed = 0;

function fixture({
  pending = 2,
  revokeFailure = false,
  resetFailure = false,
  resetMismatch = false
} = {}) {
  const calls = [];

  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });

      if (sql.includes("UPDATE paisarule_registration_otp_gmail_security")) {
        if (resetFailure) {
          return { rowCount: 0, rows: [] };
        }

        return {
          rowCount: 1,
          rows: [{
            gmail_key: resetMismatch
              ? "f".repeat(64)
              : gmailKey
          }]
        };
      }

      if (sql.includes("UPDATE paisarule_registration_otp")) {
        if (revokeFailure) {
          throw new Error("MOCK_REVOCATION_FAILURE");
        }

        return {
          rowCount: pending,
          rows: Array.from(
            { length: pending },
            (_, i) => ({
              registration_intent_id: "intent-" + i
            })
          )
        };
      }

      throw new Error("UNEXPECTED_SQL");
    }
  };

  return { client, calls };
}

function args(x, overrides = {}) {
  return {
    client: x.client,
    email: gmail,
    rateSecret: secret,
    securityState: {
      status: "NEW_CHALLENGE_REQUIRED",
      gmailKey,
      failures: 5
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

async function run() {
  await check("Two pending intents revoked", async () => {
    const x = fixture({ pending: 2 });

    const result = await recoverExpiredGmailLock(args(x));

    assert.equal(result.status, "RECOVERY_PREPARED");
    assert.equal(result.revokedCount, 2);
    assert.equal(result.freshChallengeRequired, true);
  });

  await check("Zero pending intents supported", async () => {
    const x = fixture({ pending: 0 });

    const result = await recoverExpiredGmailLock(args(x));

    assert.equal(result.revokedCount, 0);
    assert.equal(result.status, "RECOVERY_PREPARED");
  });

  await check("Revocation happens before reset", async () => {
    const x = fixture();

    await recoverExpiredGmailLock(args(x));

    assert.equal(x.calls.length, 2);
    assert.ok(
      x.calls[0].sql.includes(
        "UPDATE paisarule_registration_otp"
      )
    );
    assert.ok(
      x.calls[1].sql.includes(
        "UPDATE paisarule_registration_otp_gmail_security"
      )
    );
  });

  await check("Revocation covers all Gmail intents", async () => {
    const x = fixture();

    await recoverExpiredGmailLock(args(x));

    const sql = x.calls[0].sql;

    assert.ok(sql.includes("WHERE email = $1"));
    assert.ok(sql.includes("revoked_at IS NULL"));
    assert.ok(sql.includes("verified_at IS NULL"));
    assert.ok(sql.includes("consumed_at IS NULL"));
    assert.equal(x.calls[0].params[0], gmail);
  });

  await check("Reset requires expired lock", async () => {
    const x = fixture();

    await recoverExpiredGmailLock(args(x));

    const sql = x.calls[1].sql;

    assert.ok(sql.includes("failed_attempts = 5"));
    assert.ok(sql.includes("locked_until IS NOT NULL"));
    assert.ok(sql.includes("locked_until <= NOW()"));
  });

  await check("No internal transaction commit", async () => {
    const x = fixture();

    await recoverExpiredGmailLock(args(x));

    assert.equal(
      x.calls.some(c =>
        c.sql === "BEGIN" ||
        c.sql === "COMMIT" ||
        c.sql === "ROLLBACK"
      ),
      false
    );
  });

  await check("Locked state cannot recover", async () => {
    const x = fixture();

    await assert.rejects(
      recoverExpiredGmailLock(args(x, {
        securityState: {
          status: "LOCKED",
          gmailKey,
          failures: 5
        }
      })),
      /RECOVERY_PRECONDITION_FAILED/
    );

    assert.equal(x.calls.length, 0);
  });

  await check("Gmail key mismatch rejected", async () => {
    const x = fixture();

    await assert.rejects(
      recoverExpiredGmailLock(args(x, {
        securityState: {
          status: "NEW_CHALLENGE_REQUIRED",
          gmailKey: "0".repeat(64),
          failures: 5
        }
      })),
      /RECOVERY_PRECONDITION_FAILED/
    );

    assert.equal(x.calls.length, 0);
  });

  await check("Only five-failure state eligible", async () => {
    const x = fixture();

    await assert.rejects(
      recoverExpiredGmailLock(args(x, {
        securityState: {
          status: "NEW_CHALLENGE_REQUIRED",
          gmailKey,
          failures: 4
        }
      })),
      /RECOVERY_PRECONDITION_FAILED/
    );
  });

  await check("Invalid Gmail rejected", async () => {
    const x = fixture();

    const result = await recoverExpiredGmailLock(
      args(x, { email: "owner@example.com" })
    );

    assert.equal(result.status, "INVALID_GMAIL");
    assert.equal(x.calls.length, 0);
  });

  await check("Revocation failure propagates", async () => {
    const x = fixture({ revokeFailure: true });

    await assert.rejects(
      recoverExpiredGmailLock(args(x)),
      /MOCK_REVOCATION_FAILURE/
    );

    assert.equal(x.calls.length, 1);
  });

  await check("Reset conflict fails closed", async () => {
    const x = fixture({ resetFailure: true });

    await assert.rejects(
      recoverExpiredGmailLock(args(x)),
      /GMAIL_RECOVERY_RESET_CONFLICT/
    );
  });

  await check("Wrong reset scope rejected", async () => {
    const x = fixture({ resetMismatch: true });

    await assert.rejects(
      recoverExpiredGmailLock(args(x)),
      /GMAIL_RECOVERY_RESET_CONFLICT/
    );
  });

  await check("Only Gmail hash enters reset SQL", async () => {
    const x = fixture();

    await recoverExpiredGmailLock(args(x));

    assert.deepEqual(x.calls[1].params, [gmailKey]);
    assert.equal(
      JSON.stringify(x.calls[1].params).includes("@gmail.com"),
      false
    );
  });

  console.log("");
  console.log("TOTAL_TESTS=" + total);
  console.log("FAILED_TESTS=" + failed);
  console.log(
    "LOCK_RECOVERY_RESULT=" +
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