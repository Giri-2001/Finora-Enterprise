"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createPinCredential,
  createCloudAdminPinRepository
} = require("./paisaruleCloudAdminPinRepository");

const pin = "1234567890"; // Synthetic test value only.
const credential = createPinCredential(pin);

function fakePool(options = {}) {
  const state = {
    failures: options.failures || 0,
    lockedUntil: options.lockedUntil || null,
    statements: [],
    updates: 0,
    released: false
  };

  return {
    state,
    connect: async () => ({
      query: async (sql, params) => {
        state.statements.push(sql);

        // Distinguish BEGIN failure from an error
        // occurring after BEGIN has succeeded.
        if (
          options.failOnBegin && sql === "BEGIN"
        ) {
          throw new Error("TEST_BEGIN_FAILED");
        }

        if (
          options.failOnSelect && sql.includes("SELECT")
        ) {
          throw new Error("TEST_SELECT_FAILED");
        }

        if (sql === "BEGIN" ||
            sql === "COMMIT" ||
            sql === "ROLLBACK") {
          return { rowCount: 0 };
        }

        if (sql.includes("SELECT")) {
          if (options.missing) {
            return { rowCount: 0, rows: [] };
          }

          return {
            rowCount: 1,
            rows: [{
              pin_salt: credential.pinSalt,
              pin_hash: credential.pinHash,
              failed_attempts: state.failures,
              locked_until: state.lockedUntil
            }]
          };
        }

        if (sql.includes("UPDATE")) {
          state.failures = params[1];
          state.lockedUntil = params[2];
          state.updates++;
          return { rowCount: 1 };
        }

        throw new Error("UNEXPECTED_TEST_SQL");
      },
      release: () => { state.released = true; }
    })
  };
}

function makeRepo(pool) {
  return createCloudAdminPinRepository(pool);
}

test("PIN is salted and hashed", () => {
  const other = createPinCredential(pin);
  assert.equal(credential.pinSalt.length, 32);
  assert.equal(credential.pinHash.length, 64);
  assert.notEqual(other.pinHash, credential.pinHash);
});

test("PIN requires exactly 10 digits", () => {
  assert.throws(() => createPinCredential("12345"));
  assert.throws(() => createPinCredential("123456789a"));
});

test("correct PIN succeeds", async () => {
  const pool = fakePool();
  assert.equal(await makeRepo(pool).verifyPinRateLimited({
    adminId: "master", pin
  }), true);

  assert.equal(pool.state.failures, 0);
  assert.ok(pool.state.statements.includes("COMMIT"));
});

test("incorrect PIN increments counter", async () => {
  const pool = fakePool();
  assert.equal(await makeRepo(pool).verifyPinRateLimited({
    adminId: "master", pin: "9999999999"
  }), false);
  assert.equal(pool.state.failures, 1);
});

test("fifth failure triggers lockout", async () => {
  const pool = fakePool({ failures: 4 });
  assert.equal(await makeRepo(pool).verifyPinRateLimited({
    adminId: "master", pin: "9999999999"
  }), false);
  assert.equal(pool.state.failures, 5);
  assert.ok(pool.state.lockedUntil);
});

test("locked account rejects correct PIN", async () => {
  const pool = fakePool({
    failures: 5,
    lockedUntil: new Date(Date.now() + 600000).toISOString()
  });

  assert.equal(await makeRepo(pool).verifyPinRateLimited({
    adminId: "master", pin
  }), false);
  assert.equal(pool.state.updates, 0);
});

test("missing Admin identity fails closed", async () => {
  const pool = fakePool({ missing: true });
  assert.equal(await makeRepo(pool).verifyPinRateLimited({
    adminId: "missing", pin
  }), false);
});

test("BEGIN failure denies, no rollback required", async () => {
  const pool = fakePool({ failOnBegin: true });
  assert.equal(await makeRepo(pool).verifyPinRateLimited({
    adminId: "master", pin
  }), false);
  assert.equal(
    pool.state.statements.includes("ROLLBACK"),
    false
  );
  assert.equal(pool.state.released, true);
});

test("post-BEGIN failure attempts ROLLBACK", async () => {
  const pool = fakePool({ failOnSelect: true });
  assert.equal(await makeRepo(pool).verifyPinRateLimited({
    adminId: "master", pin
  }), false);
  assert.ok(pool.state.statements.includes("BEGIN"));
  assert.ok(pool.state.statements.includes("ROLLBACK"));
  assert.equal(pool.state.released, true);
});

test("invalid input never queries SQL", async () => {
  const pool = fakePool();
  assert.equal(await makeRepo(pool).verifyPinRateLimited({
    adminId: "master", pin: "12"
  }), false);
  assert.equal(pool.state.statements.length, 0);
});