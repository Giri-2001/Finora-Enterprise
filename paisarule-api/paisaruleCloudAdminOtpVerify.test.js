"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createCloudAdminOtpVerify } = require("./paisaruleCloudAdminOtpVerify");

const ID = "12345678-1234-4234-8234-123456789012";
const CODE = "654321";
const SECRET = Buffer.alloc(32, 7);

function setup(mode = "valid") {
  const s = { connects: 0, selects: 0, updates: 0, attempts: 0, commits: 0, rollbacks: 0, releases: 0 };
  let service;
  const pool = {
    connect: async () => {
      s.connects++;
      return {
        query: async (sql, args) => {
          if (sql === "BEGIN") return {};
          if (sql === "ROLLBACK") { s.rollbacks++; return {}; }
          if (sql === "COMMIT") {
            if (mode === "commitFail") throw Error("COMMIT_FAIL");
            s.commits++; return {};
          }
          if (sql.includes("SELECT challenge_id")) {
            s.selects++;
            assert.match(sql, /FOR UPDATE/);
            assert.match(sql, /failed_attempts < 5/);
            assert.match(sql, /expires_at > NOW\(\)/);
            assert.match(sql, /verified_at IS NULL/);
            assert.match(sql, /consumed_at IS NULL/);
            assert.equal(args[0], ID);
            if (["expired", "locked", "replayed"].includes(mode))
              return { rowCount: 0, rows: [] };
            return { rowCount: 1, rows: [{
              otp_hash: mode === "badHash" ? "bad" : service.digest(ID, CODE),
              failed_attempts: 0
            }] };
          }
          if (sql.includes("UPDATE paisarule_admin.otp_challenges")) {
            s.updates++;
            if (sql.includes("failed_attempts")) {
              assert.match(sql, /LEAST\(failed_attempts \+ 1, 5\)/);
              s.attempts++; return { rowCount: 1 };
            }
            if (mode === "updateFail") throw Error("UPDATE_FAIL");
            return { rowCount: 1, rows: [{ admin_id: "paisarule-master" }] };
          }
          throw Error("UNEXPECTED_SQL");
        },
        release: () => { s.releases++; }
      };
    }
  };
  service = createCloudAdminOtpVerify(pool, SECRET);
  return { s, service };
}

test("strong server secret mandatory", () => {
  assert.throws(() => createCloudAdminOtpVerify({ connect() {} }, Buffer.alloc(8)));
});
test("invalid OTP denied before database access", async () => {
  const h = setup();
  assert.equal((await h.service.verify({ challengeId: ID, otp: "123" })).success, false);
  assert.equal(h.s.connects, 0);
});
test("valid OTP commits once", async () => {
  const h = setup();
  const r = await h.service.verify({ challengeId: ID, otp: CODE });
  assert.equal(r.success, true);
  assert.equal(r.adminId, "paisarule-master");
  assert.equal(h.s.updates, 1);
  assert.equal(h.s.commits, 1);
  assert.equal(h.s.releases, 1);
});
test("incorrect OTP increments attempts and denies access", async () => {
  const h = setup();
  const r = await h.service.verify({ challengeId: ID, otp: "000000" });
  assert.equal(r.success, false);
  assert.equal(h.s.attempts, 1);
  assert.equal(h.s.commits, 1);
});
test("five-attempt lockout is enforced in SELECT", async () => {
  const h = setup("locked");
  assert.equal((await h.service.verify({ challengeId: ID, otp: CODE })).success, false);
  assert.equal(h.s.updates, 0);
  assert.equal(h.s.rollbacks, 1);
});
test("expired OTP cannot verify", async () => {
  const h = setup("expired");
  assert.equal((await h.service.verify({ challengeId: ID, otp: CODE })).success, false);
  assert.equal(h.s.commits, 0);
});
test("replayed OTP cannot verify", async () => {
  const h = setup("replayed");
  assert.equal((await h.service.verify({ challengeId: ID, otp: CODE })).success, false);
  assert.equal(h.s.updates, 0);
});
test("malformed stored hash fails closed", async () => {
  const h = setup("badHash");
  assert.equal((await h.service.verify({ challengeId: ID, otp: CODE })).success, false);
  assert.equal(h.s.attempts, 1);
});
test("UPDATE failure rolls back", async () => {
  const h = setup("updateFail");
  assert.equal((await h.service.verify({ challengeId: ID, otp: CODE })).success, false);
  assert.equal(h.s.rollbacks, 1);
  assert.equal(h.s.commits, 0);
  assert.equal(h.s.releases, 1);
});
test("COMMIT failure cannot report success", async () => {
  const h = setup("commitFail");
  assert.equal((await h.service.verify({ challengeId: ID, otp: CODE })).success, false);
  assert.equal(h.s.rollbacks, 1);
  assert.equal(h.s.commits, 0);
});