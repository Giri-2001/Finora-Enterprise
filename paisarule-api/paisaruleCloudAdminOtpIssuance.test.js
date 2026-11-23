"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { createCloudAdminOtpIssuance } = require("./paisaruleCloudAdminOtpIssuance");
const { createCloudAdminOtpVerify } = require("./paisaruleCloudAdminOtpVerify");

const SECRET = Buffer.alloc(32, 19);
const EMAIL = "admin@example.com";

function setup(mode = "valid") {
  const s = { connects: 0, inserts: 0, invalidations: 0,
    commits: 0, rollbacks: 0, releases: 0, args: null };
  const pool = { connect: async () => {
    s.connects++;
    return {
      query: async (sql, args) => {
        if (sql === "BEGIN") return {};
        if (sql === "ROLLBACK") { s.rollbacks++; return {}; }
        if (sql === "COMMIT") {
          if (mode === "commitFail") throw Error("COMMIT_FAILED");
          s.commits++; return {};
        }
        if (sql.includes("SELECT e.email")) {
          assert.match(sql, /FOR UPDATE OF e/);
          assert.match(sql, /e.verified_at IS NOT NULL/);
          assert.match(sql, /a.enabled = TRUE/);
          if (mode === "noEmail") return { rowCount: 0, rows: [] };
          return { rowCount: 1, rows: [{ email: EMAIL }] };
        }
        if (sql.includes("COUNT(*)::integer AS attempts")) {
          return { rows: [{
            attempts: mode === "limit" ? 5 : 0,
            cooling: mode === "cooldown"
          }] };
        }
        if (sql.includes("UPDATE paisarule_admin.otp_challenges")) {
          s.invalidations++;
          if (mode === "updateFail") throw Error("UPDATE_FAILED");
          return { rowCount: 0 };
        }
        if (sql.includes("INSERT INTO paisarule_admin.otp_challenges")) {
          s.inserts++;
          s.args = args;
          assert.match(sql, /INTERVAL '5 minutes'/);
          assert.match(args[0], /^[0-9a-f-]{36}$/);
          assert.equal(args[1], "paisarule-master");
          assert.match(args[2], /^[0-9a-f]{64}$/);
          if (mode === "insertFail") throw Error("INSERT_FAILED");
          return { rowCount: 1, rows: [{ challenge_id: args[0] }] };
        }
        throw Error("UNEXPECTED_SQL");
      },
      release: () => { s.releases++; }
    };
  } };
  const authorizeAdmin = async () => {
    if (mode === "denied") return null;
    if (mode === "authorityFail") throw Error("AUTH_FAILED");
    return { authorized: true, role: mode === "owner" ?
      "OWNER" : "MASTER_ADMIN", adminId: "paisarule-master" };
  };
  const service = createCloudAdminOtpIssuance(pool, SECRET, { authorizeAdmin });
  return { s, service };
}

test("strong secret is mandatory", () => {
  assert.throws(() => createCloudAdminOtpIssuance(
    { connect() {} }, Buffer.alloc(8), { authorizeAdmin() {} }));
});
test("trusted authority is mandatory", () => {
  assert.throws(() => createCloudAdminOtpIssuance(
    { connect() {} }, SECRET));
});
test("unverified authority cannot issue OTP", async () => {
  const h = setup("denied");
  assert.equal((await h.service.issue()).success, false);
  assert.equal(h.s.connects, 0);
});
test("Owner role cannot issue Admin OTP", async () => {
  const h = setup("owner");
  assert.equal((await h.service.issue()).success, false);
  assert.equal(h.s.connects, 0);
});
test("authority failure denies issuance", async () => {
  const h = setup("authorityFail");
  assert.equal((await h.service.issue()).success, false);
  assert.equal(h.s.connects, 0);
});
test("verified email creates hashed OTP challenge", async () => {
  const h = setup();
  const result = await h.service.issue();
  assert.equal(result.success, true);
  assert.equal(result.delivery.email, EMAIL);
  assert.match(result.delivery.otpCode, /^[0-9]{6}$/);
  assert.equal(h.s.inserts, 1);
  assert.equal(h.s.commits, 1);
  assert.equal(h.s.releases, 1);
  const verifier = createCloudAdminOtpVerify({ connect() {} }, SECRET);
  assert.equal(h.s.args[2], verifier.digest(
    result.challengeId, result.delivery.otpCode));
  assert.notEqual(h.s.args[2], result.delivery.otpCode);
});
test("unverified email cannot issue OTP", async () => {
  const h = setup("noEmail");
  assert.equal((await h.service.issue()).success, false);
  assert.equal(h.s.inserts, 0);
  assert.equal(h.s.rollbacks, 1);
});
test("five requests per hour are denied", async () => {
  const h = setup("limit");
  assert.equal((await h.service.issue()).success, false);
  assert.equal(h.s.inserts, 0);
  assert.equal(h.s.rollbacks, 1);
});
test("60-second resend cooldown enforced", async () => {
  const h = setup("cooldown");
  assert.equal((await h.service.issue()).success, false);
  assert.equal(h.s.inserts, 0);
});
test("challenge insert failure rolls back", async () => {
  const h = setup("insertFail");
  assert.equal((await h.service.issue()).success, false);
  assert.equal(h.s.rollbacks, 1);
  assert.equal(h.s.commits, 0);
  assert.equal(h.s.releases, 1);
});
test("invalidation failure rolls back", async () => {
  const h = setup("updateFail");
  assert.equal((await h.service.issue()).success, false);
  assert.equal(h.s.inserts, 0);
  assert.equal(h.s.rollbacks, 1);
});
test("COMMIT failure cannot report success", async () => {
  const h = setup("commitFail");
  assert.equal((await h.service.issue()).success, false);
  assert.equal(h.s.rollbacks, 1);
  assert.equal(h.s.commits, 0);
});