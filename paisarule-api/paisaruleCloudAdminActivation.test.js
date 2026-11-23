"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createCloudAdminActivation } = require("./paisaruleCloudAdminActivation");

function setup(mode = "valid") {
  const state = { writes: 0, commits: 0, rollbacks: 0, releases: 0, queries: [] };
  const pool = { connect: async () => ({
    query: async (sql, params) => {
      state.queries.push(sql);
      if (sql === "BEGIN") {
        if (mode === "beginFail") throw new Error("BEGIN_FAILED");
        return { rowCount: 0 };
      }
      if (sql === "COMMIT") {
        if (mode === "commitFail") throw new Error("COMMIT_FAILED");
        state.commits++;
        return { rowCount: 0 };
      }
      if (sql === "ROLLBACK") {
        state.rollbacks++;
        return { rowCount: 0 };
      }
      if (sql.includes("UPDATE paisarule_admin.admins")) {
        state.writes++;
        assert.match(sql, /a.enabled = FALSE/);
        assert.match(sql, /pin_credentials/);
        assert.equal(params[0], "paisarule-master");
        if (mode === "alreadyActive" || mode === "missingPin")
          return { rowCount: 0, rows: [] };
        if (mode === "updateFail") throw new Error("UPDATE_FAILED");
        return { rowCount: 1, rows: [{ admin_id: "paisarule-master" }] };
      }
      throw new Error("UNEXPECTED_SQL");
    },
    release: () => { state.releases++; }
  }) };
  const verifyActivationAuthority = async () => {
    if (mode === "denied") return null;
    if (mode === "authorityFail") throw new Error("AUTH_UNAVAILABLE");
    return { authorized: true,
      role: mode === "owner" ? "OWNER" : "MASTER_ADMIN",
      adminId: "paisarule-master" };
  };
  return { state, service: createCloudAdminActivation(pool,
    { verifyActivationAuthority }) };
}

test("trusted authority mandatory", () => {
  assert.throws(() => createCloudAdminActivation({ connect() {} }));
});
test("unverified identity denied", async () => {
  const h = setup("denied");
  assert.equal((await h.service.activate()).success, false);
  assert.equal(h.state.writes, 0);
});
test("Owner role denied", async () => {
  const h = setup("owner");
  assert.equal((await h.service.activate()).success, false);
  assert.equal(h.state.writes, 0);
});
test("authority failure denies activation", async () => {
  const h = setup("authorityFail");
  assert.equal((await h.service.activate()).success, false);
  assert.equal(h.state.writes, 0);
});
test("valid activation commits", async () => {
  const h = setup();
  const r = await h.service.activate();
  assert.equal(r.success, true);
  assert.equal(r.enabled, true);
  assert.equal(h.state.commits, 1);
  assert.equal(h.state.releases, 1);
});
test("already active Admin denied", async () => {
  const h = setup("alreadyActive");
  assert.equal((await h.service.activate()).success, false);
  assert.equal(h.state.rollbacks, 1);
});
test("missing PIN denies activation", async () => {
  const h = setup("missingPin");
  assert.equal((await h.service.activate()).success, false);
  assert.equal(h.state.rollbacks, 1);
});
test("database UPDATE failure rolls back", async () => {
  const h = setup("updateFail");
  assert.equal((await h.service.activate()).success, false);
  assert.equal(h.state.rollbacks, 1);
  assert.equal(h.state.releases, 1);
});
test("BEGIN failure cannot activate", async () => {
  const h = setup("beginFail");
  assert.equal((await h.service.activate()).success, false);
  assert.equal(h.state.rollbacks, 0);
});
test("COMMIT failure cannot report success", async () => {
  const h = setup("commitFail");
  assert.equal((await h.service.activate()).success, false);
  assert.equal(h.state.rollbacks, 1);
});
test("client supplied identity is ignored", async () => {
  const h = setup();
  const r = await h.service.activate({ adminId: "attacker", authorized: true });
  assert.equal(r.success, true);
  assert.equal(r.adminId, "paisarule-master");
});