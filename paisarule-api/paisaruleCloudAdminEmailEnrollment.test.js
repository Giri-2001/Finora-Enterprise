"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createCloudAdminEmailEnrollment } = require("./paisaruleCloudAdminEmailEnrollment");

const EMAIL = "admin@example.com";

function setup(mode = "valid") {
  const s = { connects: 0, inserts: 0, commits: 0, rollbacks: 0, releases: 0, email: null };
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
        if (sql.includes("INSERT INTO paisarule_admin.admin_emails")) {
          s.inserts++;
          assert.match(sql, /verified_at/);
          assert.match(sql, /SELECT a.admin_id, \$2, NULL/);
          assert.match(sql, /a.enabled = FALSE/);
          assert.match(sql, /pin_credentials/);
          assert.match(sql, /ON CONFLICT DO NOTHING/);
          assert.equal(args[0], "paisarule-master");
          s.email = args[1];
          if (mode === "insertFail") throw Error("INSERT_FAILED");
          if (["duplicate", "active", "noPin"].includes(mode))
            return { rowCount: 0, rows: [] };
          return { rowCount: 1, rows: [{
            admin_id: "paisarule-master",
            verified_at: mode === "alreadyVerified" ? new Date() : null
          }] };
        }
        throw Error("UNEXPECTED_SQL");
      },
      release: () => { s.releases++; }
    };
  } };
  const authorizeBootstrap = async () => {
    if (mode === "denied") return null;
    if (mode === "authorityFail") throw Error("AUTH_FAILED");
    return {
      authorized: true,
      role: mode === "owner" ? "OWNER" : "MASTER_ADMIN",
      adminId: "paisarule-master"
    };
  };
  return { s, service: createCloudAdminEmailEnrollment(pool, { authorizeBootstrap }) };
}

test("trusted Bootstrap Authority required", () => {
  assert.throws(() => createCloudAdminEmailEnrollment({ connect() {} }));
});

test("invalid email denied before database", async () => {
  const h = setup();
  const r = await h.service.enroll({ email: "invalid" });
  assert.equal(r.success, false);
  assert.equal(h.s.connects, 0);
});

test("unverified Bootstrap request denied", async () => {
  const h = setup("denied");
  assert.equal((await h.service.enroll({ email: EMAIL })).success, false);
  assert.equal(h.s.connects, 0);
});

test("Owner role cannot enroll Admin Email", async () => {
  const h = setup("owner");
  assert.equal((await h.service.enroll({ email: EMAIL })).success, false);
  assert.equal(h.s.connects, 0);
});

test("Bootstrap failure denies enrollment", async () => {
  const h = setup("authorityFail");
  assert.equal((await h.service.enroll({ email: EMAIL })).success, false);
  assert.equal(h.s.connects, 0);
});

test("valid enrollment stores unverified email", async () => {
  const h = setup();
  const r = await h.service.enroll({ email: EMAIL });
  assert.equal(r.success, true);
  assert.equal(r.emailVerified, false);
  assert.equal(h.s.inserts, 1);
  assert.equal(h.s.commits, 1);
  assert.equal(h.s.releases, 1);
});

test("email normalized before database insert", async () => {
  const h = setup();
  const r = await h.service.enroll({ email: " ADMIN@EXAMPLE.COM " });
  assert.equal(r.success, true);
  assert.equal(h.s.email, EMAIL);
});

test("duplicate email cannot overwrite existing record", async () => {
  const h = setup("duplicate");
  assert.equal((await h.service.enroll({ email: EMAIL })).success, false);
  assert.equal(h.s.commits, 0);
  assert.equal(h.s.rollbacks, 1);
});

test("already active Admin cannot bootstrap email", async () => {
  const h = setup("active");
  assert.equal((await h.service.enroll({ email: EMAIL })).success, false);
  assert.equal(h.s.rollbacks, 1);
});

test("Admin without enrolled PIN cannot enroll email", async () => {
  const h = setup("noPin");
  assert.equal((await h.service.enroll({ email: EMAIL })).success, false);
  assert.equal(h.s.rollbacks, 1);
});

test("unexpected preverified record cannot succeed", async () => {
  const h = setup("alreadyVerified");
  assert.equal((await h.service.enroll({ email: EMAIL })).success, false);
  assert.equal(h.s.rollbacks, 1);
});

test("database insert failure rolls back", async () => {
  const h = setup("insertFail");
  assert.equal((await h.service.enroll({ email: EMAIL })).success, false);
  assert.equal(h.s.rollbacks, 1);
  assert.equal(h.s.releases, 1);
});

test("COMMIT failure cannot report success", async () => {
  const h = setup("commitFail");
  assert.equal((await h.service.enroll({ email: EMAIL })).success, false);
  assert.equal(h.s.commits, 0);
  assert.equal(h.s.rollbacks, 1);
});