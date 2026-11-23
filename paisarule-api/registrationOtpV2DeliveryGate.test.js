"use strict";

const assert = require("node:assert/strict");

const { inspectV2OtpDelivery } =
  require("./registrationOtpV2DeliveryGate");

const intentId = "11111111-1111-4111-8111-111111111111";
const challengeId = "22222222-2222-4222-8222-222222222222";
const now = 1800000000000;

let total = 0;
let failed = 0;

function fixture(overrides = {}, options = {}) {
  const calls = [];

  const row = {
    registration_intent_id: intentId,
    email: "owner@gmail.com",
    challenge_id: challengeId,
    request_id: "33333333-3333-4333-8333-333333333333",
    otp_salt: "a".repeat(32),
    otp_digest: "b".repeat(64),
    issued_at: new Date(now - 1000),
    expires_at: new Date(now + 599000),
    resend_after: new Date(now + 59000),
    failed_attempts: 0,
    locked_until: null,
    revoked_at: null,
    verified_at: null,
    consumed_at: null,
    delivery_status: "SENT",
    database_now: new Date(now),
    ...overrides
  };

  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });

      if (options.fail) {
        throw new Error("MOCK_DATABASE_FAILURE");
      }

      if (!sql.includes("FOR UPDATE OF otp")) {
        throw new Error("MISSING_ROW_LOCK");
      }

      if (!sql.includes(
        "LEFT JOIN paisarule_otp_request_events"
      )) {
        throw new Error("DELIVERY_JOIN_MISSING");
      }

      if (!sql.includes(
        "delivery.challenge_id = otp.challenge_id"
      )) {
        throw new Error("CHALLENGE_JOIN_MISSING");
      }

      if (!sql.includes(
        "delivery.request_id = otp.request_id"
      )) {
        throw new Error("REQUEST_JOIN_MISSING");
      }

      if (options.notFound) {
        return { rows: [], rowCount: 0 };
      }

      return { rows: [{ ...row }], rowCount: 1 };
    }
  };

  return { client, calls, row };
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
    console.error("FAIL: " + name + " - " + error.message);
  }
}

async function run() {
  await check("Confirmed SENT challenge is READY", async () => {
    const x = fixture();
    const result = await inspectV2OtpDelivery(args(x));

    assert.equal(result.status, "READY");
    assert.equal(result.now, now);
    assert.equal(result.row.challenge_id, challengeId);
  });

  await check("Missing delivery event is rejected", async () => {
    const x = fixture({ delivery_status: null });
    const r = await inspectV2OtpDelivery(args(x));

    assert.equal(r.status, "DELIVERY_NOT_CONFIRMED");
  });

  await check("RESERVED cannot verify", async () => {
    const x = fixture({ delivery_status: "RESERVED" });
    const r = await inspectV2OtpDelivery(args(x));

    assert.equal(r.status, "DELIVERY_PENDING");
  });

  await check("FAILED delivery cannot verify", async () => {
    const x = fixture({ delivery_status: "FAILED" });
    const r = await inspectV2OtpDelivery(args(x));

    assert.equal(r.status, "DELIVERY_FAILED");
  });

  await check("Revoked challenge cannot verify", async () => {
    const x = fixture({
      revoked_at: new Date(now - 500)
    });

    const r = await inspectV2OtpDelivery(args(x));

    assert.equal(r.status, "REVOKED");
  });

  await check("Consumed challenge cannot verify", async () => {
    const x = fixture({
      consumed_at: new Date(now - 500)
    });

    const r = await inspectV2OtpDelivery(args(x));

    assert.equal(r.status, "CONSUMED");
  });

  await check("Verified challenge cannot replay", async () => {
    const x = fixture({
      verified_at: new Date(now - 500)
    });

    const r = await inspectV2OtpDelivery(args(x));

    assert.equal(r.status, "ALREADY_VERIFIED");
  });

  await check("Exact 10-minute expiry boundary", async () => {
    const x = fixture({
      expires_at: new Date(now)
    });

    const r = await inspectV2OtpDelivery(args(x));

    assert.equal(r.status, "EXPIRED");
  });

  await check("Five attempts exhaust challenge", async () => {
    const x = fixture({ failed_attempts: 5 });
    const r = await inspectV2OtpDelivery(args(x));

    assert.equal(r.status, "CHALLENGE_EXHAUSTED");
  });

  await check("Challenge mismatch returns NOT_FOUND", async () => {
    const x = fixture({}, { notFound: true });

    const r = await inspectV2OtpDelivery(args(x, {
      challengeId: "44444444-4444-4444-8444-444444444444"
    }));

    assert.equal(r.status, "NOT_FOUND");
  });

  await check("Invalid Gmail rejected before SQL", async () => {
    const x = fixture();

    const r = await inspectV2OtpDelivery(args(x, {
      email: "owner@example.com"
    }));

    assert.equal(r.status, "INVALID_REQUEST");
    assert.equal(x.calls.length, 0);
  });

  await check("SQL binds exact three identifiers", async () => {
    const x = fixture();

    await inspectV2OtpDelivery(args(x));

    assert.deepEqual(x.calls[0].params, [
      intentId,
      "owner@gmail.com",
      challengeId
    ]);

    assert.ok(x.calls[0].sql.includes(
      "FOR UPDATE OF otp"
    ));
  });

  await check("Database failure propagates", async () => {
    const x = fixture({}, { fail: true });

    await assert.rejects(
      inspectV2OtpDelivery(args(x)),
      /MOCK_DATABASE_FAILURE/
    );
  });

  console.log("");
  console.log("TOTAL_TESTS=" + total);
  console.log("FAILED_TESTS=" + failed);
  console.log(
    "V2_DELIVERY_GATE_RESULT=" +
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