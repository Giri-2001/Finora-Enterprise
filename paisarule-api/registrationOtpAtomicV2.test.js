"use strict";

const assert = require("node:assert/strict");

const { createRegistrationIntentCredential } =
  require("./registrationIntentAuth");
const { createOtp } = require("./registrationOtpCore");

const { verifyRegistrationOtpAtomicV2 } =
  require("./registrationOtpAtomicV2");

const intentId = "11111111-1111-4111-8111-111111111111";
const challengeId = "22222222-2222-4222-8222-222222222222";
const requestId = "33333333-3333-4333-8333-333333333333";
const otpSecret = "otp-verify-test-" + "a".repeat(48);
const rateSecret = "rate-verify-test-" + "b".repeat(48);
const now = 1800000000000;

const tokenSecret =
  "atomic-verify-intent-test-" + "x".repeat(48);

const authCredential =
  createRegistrationIntentCredential({
    registrationIntentId: intentId,
    email: "owner@gmail.com",
    tokenSecret
  });

let total = 0;
let failed = 0;

function fixture({
  globalFailures = 0,
  localFailures = 0,
  locked = false,
  expiredGlobalLock = false,
  delivery = "SENT",
  revoked = false,
  consumed = false,
  verified = false,
  expired = false,
  notFound = false,
  failUpdate = null
} = {}) {
  const generated = createOtp({
    email: "owner@gmail.com",
    secret: otpSecret,
    now: now - 1000
  });

  const calls = [];
  let active = false;
  let key = null;

  let current = {
    globalFailures,
    localFailures,
    verified
  };

  let staged = null;

  const row = {
    registration_intent_id: intentId,
    email: "owner@gmail.com",
    challenge_id: challengeId,
    request_id: requestId,
    otp_salt: generated.record.salt,
    otp_digest: generated.record.codeDigest,
    issued_at: new Date(now - 1000),
    expires_at: new Date(
      now + (expired ? -1000 : 599000)
    ),
    resend_after: new Date(now + 59000),
    failed_attempts: localFailures,
    locked_until: null,
    revoked_at: revoked ? new Date(now - 500) : null,
    verified_at: verified ? new Date(now - 500) : null,
    consumed_at: consumed ? new Date(now - 500) : null,
    delivery_status: delivery,
    database_now: new Date(now)
  };

  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });

      if (sql === "BEGIN") {
        assert.equal(active, false);
        active = true;
        staged = { ...current };
        return { rows: [], rowCount: 0 };
      }

      if (sql === "COMMIT") {
        assert.equal(active, true);
        current = { ...staged };
        active = false;
        return { rows: [], rowCount: 0 };
      }

      if (sql === "ROLLBACK") {
        assert.equal(active, true);
        staged = null;
        active = false;
        return { rows: [], rowCount: 0 };
      }

      assert.equal(active, true, "SQL outside transaction");

      if (sql.includes("pg_advisory_xact_lock")) {
        return { rows: [], rowCount: 1 };
      }

      if (sql.includes(
        "INSERT INTO paisarule_registration_otp_gmail_security"
      )) {
        key = params[0];
        return { rows: [], rowCount: 0 };
      }

      if (/FROM\s+paisarule_registration_otp_gmail_security\s+WHERE/i.test(sql)) {
        return {
          rows: [{
            gmail_key: key,
            failed_attempts: staged.globalFailures,
            locked_until:
              locked
                ? new Date(
                    now + (expiredGlobalLock ? -1000 : 900000)
                  )
                : null,
            database_now: new Date(now)
          }],
          rowCount: 1
        };
      }

      if (/FROM\s+paisarule_registration_intents\s+WHERE\b/i.test(sql)) {
        assert.ok(sql.includes("FOR UPDATE"));
        assert.deepEqual(params, [
          intentId,
          "owner@gmail.com"
        ]);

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

      if (sql.includes("FOR UPDATE OF otp")) {
        assert.ok(
          sql.includes("delivery.challenge_id = otp.challenge_id")
        );
        assert.ok(
          sql.includes("delivery.request_id = otp.request_id")
        );

        return {
          rows: notFound ? [] : [{
            ...row,
            failed_attempts: staged.localFailures,
            verified_at: staged.verified
              ? new Date(now - 500)
              : null
          }],
          rowCount: notFound ? 0 : 1
        };
      }

      if (/UPDATE\s+paisarule_registration_otp_gmail_security/i.test(sql)) {
        if (failUpdate === "global") {
          return { rows: [], rowCount: 0 };
        }

        if (sql.includes("last_success_at")) {
          staged.globalFailures = 0;
          return {
            rows: [{ gmail_key: key }],
            rowCount: 1
          };
        }

        assert.equal(params[1], staged.globalFailures + 1);
        staged.globalFailures = params[1];

        return {
          rows: [{
            failed_attempts: staged.globalFailures,
            locked_until: staged.globalFailures === 5
              ? new Date(now + 900000)
              : null
          }],
          rowCount: 1
        };
      }

      if (/UPDATE\s+paisarule_registration_otp\s/i.test(sql)) {
        if (failUpdate === "otp") {
          return { rows: [], rowCount: 0 };
        }

        if (sql.includes("SET verified_at = NOW()")) {
          staged.verified = true;
          return {
            rows: [{ challenge_id: challengeId }],
            rowCount: 1
          };
        }

        if (sql.includes("SET failed_attempts = $5")) {
          assert.equal(params[5], staged.localFailures);
          staged.localFailures = params[4];
          return {
            rows: [{
              failed_attempts: staged.localFailures
            }],
            rowCount: 1
          };
        }
      }

      throw new Error("UNEXPECTED_SQL");
    }
  };

  return {
    client,
    calls,
    code: generated.code,
    get state() { return current; },
    get active() { return active; }
  };
}

function args(x, overrides = {}) {
  return {
    client: x.client,
    registrationIntentId: intentId,
    email: "OWNER@GMAIL.COM",
    challengeId,
    code: x.code,
    otpSecret,
    rateSecret,
    bearerToken: authCredential.bearerToken,
    tokenSecret,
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

function rollbackVerified(x) {
  assert.equal(x.calls.at(-1).sql, "ROLLBACK");
  assert.equal(
    x.calls.some(c => c.sql === "COMMIT"),
    false
  );
  assert.equal(x.active, false);
}

async function run() {
  await check("Correct OTP verifies and commits", async () => {
    const x = fixture();
    const r = await verifyRegistrationOtpAtomicV2(args(x));

    assert.deepEqual(r, { status: "VERIFIED" });
    assert.equal(x.state.verified, true);
    assert.equal(x.calls.at(-1).sql, "COMMIT");
  });

  await check("Correct OTP resets previous Gmail failures", async () => {
    const x = fixture({ globalFailures: 3 });
    const r = await verifyRegistrationOtpAtomicV2(args(x));

    assert.equal(r.status, "VERIFIED");
    assert.equal(x.state.globalFailures, 0);
  });

  await check("Wrong OTP increments both counters", async () => {
    const x = fixture();
    const r = await verifyRegistrationOtpAtomicV2(
      args(x, { code: "INVALID" })
    );

    assert.equal(r.status, "INCORRECT");
    assert.equal(x.state.globalFailures, 1);
    assert.equal(x.state.localFailures, 1);
    assert.equal(r.remainingAttempts, 4);
  });

  await check("Fifth Gmail failure activates lock", async () => {
    const x = fixture({ globalFailures: 4 });
    const r = await verifyRegistrationOtpAtomicV2(
      args(x, { code: "INVALID" })
    );

    assert.equal(r.status, "LOCKED");
    assert.equal(r.remainingAttempts, 0);
    assert.equal(x.state.globalFailures, 5);
  });

  await check("Active Gmail lock blocks correct OTP", async () => {
    const x = fixture({
      globalFailures: 5,
      locked: true
    });

    const r = await verifyRegistrationOtpAtomicV2(args(x));

    assert.equal(r.status, "LOCKED");
    rollbackVerified(x);
  });

  await check("Expired global lock requires new OTP", async () => {
    const x = fixture({
      globalFailures: 5,
      locked: true,
      expiredGlobalLock: true
    });

    const r = await verifyRegistrationOtpAtomicV2(args(x));

    assert.equal(r.status, "NEW_OTP_REQUIRED");
    rollbackVerified(x);
  });

  await check("RESERVED delivery cannot verify", async () => {
    const x = fixture({ delivery: "RESERVED" });
    const r = await verifyRegistrationOtpAtomicV2(args(x));

    assert.equal(r.status, "DELIVERY_PENDING");
    rollbackVerified(x);
  });

  await check("Revoked OTP cannot verify", async () => {
    const x = fixture({ revoked: true });
    const r = await verifyRegistrationOtpAtomicV2(args(x));

    assert.equal(r.status, "REVOKED");
    rollbackVerified(x);
  });

  await check("Consumed OTP cannot replay", async () => {
    const x = fixture({ consumed: true });
    const r = await verifyRegistrationOtpAtomicV2(args(x));

    assert.equal(r.status, "CONSUMED");
    rollbackVerified(x);
  });

  await check("Expired OTP cannot verify", async () => {
    const x = fixture({ expired: true });
    const r = await verifyRegistrationOtpAtomicV2(args(x));

    assert.equal(r.status, "EXPIRED");
    rollbackVerified(x);
  });

  await check("Wrong OTP update failure rolls back Gmail count", async () => {
    const x = fixture({ failUpdate: "otp" });

    await assert.rejects(
      verifyRegistrationOtpAtomicV2(
        args(x, { code: "INVALID" })
      ),
      /OTP_FAILURE_UPDATE_CONFLICT/
    );

    rollbackVerified(x);
    assert.equal(x.state.globalFailures, 0);
    assert.equal(x.state.localFailures, 0);
  });

  await check("Gmail success reset failure rolls back verify", async () => {
    const x = fixture({ failUpdate: "global" });

    await assert.rejects(
      verifyRegistrationOtpAtomicV2(args(x)),
      /GMAIL_SUCCESS_RESET_CONFLICT/
    );

    rollbackVerified(x);
    assert.equal(x.state.verified, false);
  });

  await check("Invalid intent rejected before BEGIN", async () => {
    const x = fixture();

    const r = await verifyRegistrationOtpAtomicV2(
      args(x, { registrationIntentId: "invalid" })
    );

    assert.equal(r.status, "INVALID_REQUEST");
    assert.equal(x.calls.length, 0);
  });

  await check("Challenge lookup uses delivery gate", async () => {
    const x = fixture({ notFound: true });
    const r = await verifyRegistrationOtpAtomicV2(args(x));

    assert.equal(r.status, "NOT_FOUND");
    rollbackVerified(x);
  });

  await check("No OTP or digest returned to caller", async () => {
    const x = fixture();
    const r = await verifyRegistrationOtpAtomicV2(args(x));

    const serialized = JSON.stringify(r);

    assert.equal(serialized.includes(x.code), false);
    assert.equal(serialized.includes("otp_digest"), false);
    assert.equal(serialized.includes("otp_salt"), false);
  });

  await check("Wrong intent token blocks correct OTP", async () => {
    const x = fixture();

    const result = await verifyRegistrationOtpAtomicV2(
      args(x, {
        bearerToken: "f".repeat(64)
      })
    );

    assert.equal(result.status, "UNAUTHORIZED");
    rollbackVerified(x);

    assert.equal(x.state.verified, false);
    assert.equal(x.state.globalFailures, 0);

    assert.equal(
      x.calls.some(c =>
        c.sql.includes("FOR UPDATE OF otp")
      ),
      false
    );

    assert.equal(
      x.calls.some(c =>
        /UPDATE\s+paisarule_registration_otp\s/i.test(c.sql)
      ),
      false
    );
  });

  await check("Missing intent token fails closed", async () => {
    const x = fixture();

    const result = await verifyRegistrationOtpAtomicV2(
      args(x, { bearerToken: undefined })
    );

    assert.equal(result.status, "UNAUTHORIZED");
    rollbackVerified(x);

    assert.equal(
      x.calls.some(c =>
        c.sql.includes("FOR UPDATE OF otp")
      ),
      false
    );

    assert.equal(x.state.verified, false);
    assert.equal(x.state.localFailures, 0);
    assert.equal(x.state.globalFailures, 0);
  });

  console.log("");
  console.log("TOTAL_TESTS=" + total);
  console.log("FAILED_TESTS=" + failed);
  console.log(
    "ATOMIC_V2_RESULT=" +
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