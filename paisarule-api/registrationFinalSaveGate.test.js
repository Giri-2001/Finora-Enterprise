"use strict";

const assert = require("node:assert/strict");

const { inspectVerifiedOtpForFinalSave } =
  require("./registrationFinalSaveGate");

const intentId =
  "11111111-1111-4111-8111-111111111111";

const challengeId =
  "22222222-2222-4222-8222-222222222222";

const requestId =
  "33333333-3333-4333-8333-333333333333";

const now = 1800000000000;

let total = 0;
let failed = 0;

function fixture(options = {}) {
  const calls = [];

  const row = {
    registration_intent_id: intentId,
    email: "owner@gmail.com",
    challenge_id: challengeId,
    request_id: requestId,
    issued_at: new Date(now - 300000),
    expires_at: new Date(now + 300000),
    verified_at: new Date(now - 60000),
    consumed_at: null,
    revoked_at: null,
    delivery_status: "SENT",
    database_now: new Date(now),
    ...options.row
  };

  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });

      if (options.failDb) {
        throw new Error("MOCK_DATABASE_FAILURE");
      }

      assert.match(
        sql,
        /FROM paisarule_registration_otp AS otp/
      );

      assert.match(sql, /FOR UPDATE OF otp/);

      assert.match(
        sql,
        /delivery.request_id = otp.request_id/
      );

      assert.match(
        sql,
        /delivery.challenge_id = otp.challenge_id/
      );

      assert.deepEqual(params, [
        intentId,
        "owner@gmail.com",
        challengeId
      ]);

      const rows = options.missing
        ? []
        : options.duplicate
          ? [row, row]
          : [row];

      return { rows, rowCount: rows.length };
    }
  };

  return { client, calls };
}

function args(x, overrides = {}) {
  return {
    client: x.client,
    registrationIntentId: intentId,
    email: "OWNER@GMAIL.COM",
    challengeId,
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
    console.error(
      "FAIL: " + name + " - " + error.message
    );
  }
}

async function run() {
  await check("Verified SENT OTP is READY", async () => {
    const x = fixture();
    const r = await inspectVerifiedOtpForFinalSave(args(x));

    assert.equal(r.status, "READY");
    assert.equal(r.registrationIntentId, intentId);
    assert.equal(r.challengeId, challengeId);
    assert.equal(r.requestId, requestId);
  });

  await check("Unverified OTP rejected", async () => {
    const x = fixture({
      row: { verified_at: null }
    });

    const r = await inspectVerifiedOtpForFinalSave(args(x));
    assert.equal(r.status, "NOT_VERIFIED");
  });

  await check("RESERVED delivery rejected", async () => {
    const x = fixture({
      row: { delivery_status: "RESERVED" }
    });

    const r = await inspectVerifiedOtpForFinalSave(args(x));
    assert.equal(r.status, "DELIVERY_NOT_CONFIRMED");
  });

  await check("FAILED delivery rejected", async () => {
    const x = fixture({
      row: { delivery_status: "FAILED" }
    });

    const r = await inspectVerifiedOtpForFinalSave(args(x));
    assert.equal(r.status, "DELIVERY_NOT_CONFIRMED");
  });

  await check("Revoked OTP rejected", async () => {
    const x = fixture({
      row: { revoked_at: new Date(now - 1000) }
    });

    const r = await inspectVerifiedOtpForFinalSave(args(x));
    assert.equal(r.status, "REVOKED");
  });

  await check("Consumed OTP rejected", async () => {
    const x = fixture({
      row: { consumed_at: new Date(now - 1000) }
    });

    const r = await inspectVerifiedOtpForFinalSave(args(x));
    assert.equal(r.status, "ALREADY_CONSUMED");
  });

  await check("Verification after expiry rejected", async () => {
    const x = fixture({
      row: { verified_at: new Date(now + 400000) }
    });

    await assert.rejects(
      inspectVerifiedOtpForFinalSave(args(x)),
      /INVALID_OTP_VERIFICATION_TIMELINE/
    );
  });

  await check("Verification before issuance rejected", async () => {
    const x = fixture({
      row: { verified_at: new Date(now - 400000) }
    });

    await assert.rejects(
      inspectVerifiedOtpForFinalSave(args(x)),
      /INVALID_OTP_VERIFICATION_TIMELINE/
    );
  });

  await check("Wrong challenge returns NOT_FOUND", async () => {
    const x = fixture({ missing: true });

    const r = await inspectVerifiedOtpForFinalSave(
      args(x)
    );

    assert.equal(r.status, "NOT_FOUND");
  });

  await check("Invalid Gmail rejected before SQL", async () => {
    const x = fixture();

    const r = await inspectVerifiedOtpForFinalSave(
      args(x, { email: "owner@example.com" })
    );

    assert.equal(r.status, "INVALID_REQUEST");
    assert.equal(x.calls.length, 0);
  });

  await check("No BEGIN or COMMIT inside helper", async () => {
    const x = fixture();

    await inspectVerifiedOtpForFinalSave(args(x));

    assert.equal(x.calls.length, 1);
    assert.equal(
      x.calls.some(c =>
        ["BEGIN", "COMMIT", "ROLLBACK"].includes(c.sql)
      ),
      false
    );
  });

  await check("Database failures propagate", async () => {
    const x = fixture({ failDb: true });

    await assert.rejects(
      inspectVerifiedOtpForFinalSave(args(x)),
      /MOCK_DATABASE_FAILURE/
    );
  });

  console.log("");
  console.log("TOTAL_TESTS=" + total);
  console.log("FAILED_TESTS=" + failed);
  console.log(
    "FINAL_SAVE_GATE_RESULT=" +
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