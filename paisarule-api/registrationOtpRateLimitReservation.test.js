"use strict";

const assert = require("node:assert/strict");
const {
  reserveOtpRateLimit
} = require("./registrationOtpRateLimitReservation");

const gmailKey = "a".repeat(64);
const ipKey = "b".repeat(64);
const requestId = "11111111-1111-4111-8111-111111111111";
const challengeId = "22222222-2222-4222-8222-222222222222";

let total = 0;
let failed = 0;

function fixture(counts = {}) {
  const calls = [];
  let inserted = false;
  let queryFailure = false;

  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });

      if (sql.includes("pg_advisory_xact_lock")) {
        return { rows: [], rowCount: 1 };
      }

      if (sql.includes("COUNT(*) FILTER")) {
        if (queryFailure) {
          throw new Error("MOCK_DB_FAILURE");
        }

        return {
          rows: [{
            gmail_hour: counts.gmailHour ?? "0",
            gmail_day: counts.gmailDay ?? "0",
            ip_hour: counts.ipHour ?? "0"
          }],
          rowCount: 1
        };
      }

      if (sql.includes("INSERT INTO paisarule_otp_request_events")) {
        inserted = true;

        return {
          rows: [{ request_id: requestId }],
          rowCount: 1
        };
      }

      throw new Error("UNEXPECTED_SQL");
    }
  };

  return {
    client,
    calls,
    get inserted() { return inserted; },
    failQuery() { queryFailure = true; }
  };
}

function args(x) {
  return {
    client: x.client,
    gmailKey,
    ipKey,
    requestId,
    challengeId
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
  await check("First request reserves successfully", async () => {
    const x = fixture();
    const r = await reserveOtpRateLimit(args(x));

    assert.equal(r.status, "RESERVED");
    assert.equal(x.inserted, true);
  });

  await check("Fifth Gmail request allowed", async () => {
    const x = fixture({ gmailHour: "4" });
    const r = await reserveOtpRateLimit(args(x));

    assert.equal(r.status, "RESERVED");
  });

  await check("Sixth Gmail request denied", async () => {
    const x = fixture({ gmailHour: "5" });
    const r = await reserveOtpRateLimit(args(x));

    assert.equal(r.status, "GMAIL_HOURLY_LIMIT");
    assert.equal(x.inserted, false);
  });

  await check("Gmail daily limit enforced", async () => {
    const x = fixture({
      gmailHour: "0",
      gmailDay: "12"
    });

    const r = await reserveOtpRateLimit(args(x));

    assert.equal(r.status, "GMAIL_DAILY_LIMIT");
    assert.equal(x.inserted, false);
  });

  await check("IP hourly limit enforced", async () => {
    const x = fixture({ ipHour: "20" });
    const r = await reserveOtpRateLimit(args(x));

    assert.equal(r.status, "IP_HOURLY_LIMIT");
    assert.equal(x.inserted, false);
  });

  await check("Both locks precede rate count", async () => {
    const x = fixture();
    await reserveOtpRateLimit(args(x));

    assert.ok(x.calls[0].sql.includes("927452"));
    assert.ok(x.calls[1].sql.includes("927453"));
    assert.ok(x.calls[2].sql.includes("COUNT(*) FILTER"));
    assert.ok(x.calls[3].sql.includes("INSERT INTO"));
  });

  await check("DB NOW defines rolling windows", async () => {
    const x = fixture();
    await reserveOtpRateLimit(args(x));

    const sql = x.calls[2].sql;

    assert.ok(sql.includes("NOW() - INTERVAL '1 hour'"));
    assert.ok(sql.includes("NOW() - INTERVAL '24 hours'"));
  });

  await check("Reservation remains transaction-owned", async () => {
    const x = fixture();
    await reserveOtpRateLimit(args(x));

    assert.equal(
      x.calls.some(c =>
        c.sql === "BEGIN" ||
        c.sql === "COMMIT" ||
        c.sql === "ROLLBACK"
      ),
      false
    );
  });

  await check("Only hashed keys enter SQL", async () => {
    const x = fixture();
    await reserveOtpRateLimit(args(x));

    const parameters = x.calls.flatMap(c => c.params);

    assert.ok(parameters.includes(gmailKey));
    assert.ok(parameters.includes(ipKey));
    assert.equal(
      parameters.some(value =>
        typeof value === "string" &&
        value.includes("@gmail.com")
      ),
      false
    );
  });

  await check("Invalid keys rejected before SQL", async () => {
    const x = fixture();

    const r = await reserveOtpRateLimit({
      ...args(x),
      gmailKey: "owner@gmail.com"
    });

    assert.equal(r.status, "INVALID_REQUEST");
    assert.equal(x.calls.length, 0);
  });

  await check("Malformed counter fails closed", async () => {
    const x = fixture({ gmailHour: "INVALID" });

    await assert.rejects(
      reserveOtpRateLimit(args(x)),
      /INVALID_RATE_LIMIT_COUNT/
    );

    assert.equal(x.inserted, false);
  });

  await check("Database error fails closed", async () => {
    const x = fixture();
    x.failQuery();

    await assert.rejects(
      reserveOtpRateLimit(args(x)),
      /MOCK_DB_FAILURE/
    );

    assert.equal(x.inserted, false);
  });

  console.log("");
  console.log("TOTAL_TESTS=" + total);
  console.log("FAILED_TESTS=" + failed);
  console.log(
    "RATE_RESERVATION_RESULT=" +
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