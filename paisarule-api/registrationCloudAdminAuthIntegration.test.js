"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createRegistrationCloudAdminAuthIntegration } =
  require("./registrationCloudAdminAuthIntegration");

const NAME = "__Host-pr_admin_session";
const TOKEN = "a".repeat(64);
const SESSION = "123e4567-e89b-42d3-a456-426614174000";

function principal(overrides = {}) {
  return { role: "MASTER_ADMIN",
    adminId: "paisarule-master-admin",
    active: true, stepUpVerified: true,
    sessionId: SESSION, ...overrides };
}

function request(cookie = NAME + "=" + TOKEN) {
  return { headers: { cookie } };
}

function setup(overrides = {}) {
  const calls = { access: 0, session: 0, csrf: 0 };
  const auth = createRegistrationCloudAdminAuthIntegration({
    verifyAccess: async () => {
      calls.access++;
      return overrides.access === undefined
        ? true : overrides.access;
    },
    sessionService: {
      verifySession: async token => {
        calls.session++;
        assert.equal(token, TOKEN);
        return overrides.principal === undefined
          ? principal() : overrides.principal;
      }
    },
    csrfService: {
      verifyCsrf: async input => {
        calls.csrf++;
        assert.equal(input.principal.sessionId, SESSION);
        return overrides.csrf === undefined
          ? true : overrides.csrf;
      }
    }
  });
  return { auth, calls };
}

test("01 verified cookie grants read", async () => {
  const x = setup();
  const result = await x.auth.authenticateRead(request());
  assert.equal(result.role, "PAISARULE_ADMIN");
  assert.equal(x.calls.session, 1);
  assert.equal(x.calls.csrf, 0);
});

test("02 verified write checks session-bound CSRF", async () => {
  const x = setup();
  const result = await x.auth.authenticateWrite(request());
  assert.equal(result.reviewerId, "paisarule-master-admin");
  assert.equal(x.calls.csrf, 1);
});

test("03 missing cookie cannot verify session", async () => {
  const x = setup();
  assert.equal(await x.auth.authenticateRead(request("other=1")), null);
  assert.equal(x.calls.session, 0);
});

test("04 duplicate cookie denied", async () => {
  const x = setup();
  const raw = NAME + "=" + TOKEN + "; " + NAME + "=" + TOKEN;
  assert.equal(await x.auth.authenticateWrite(request(raw)), null);
  assert.equal(x.calls.session, 0);
});

test("05 incorrect token format denied", async () => {
  const x = setup();
  assert.equal(await x.auth.authenticateRead(
    request(NAME + "=" + "A".repeat(64))), null);
  assert.equal(x.calls.session, 0);
});

test("06 Access denied before session lookup", async () => {
  const x = setup({ access: false });
  assert.equal(await x.auth.authenticateRead(request()), null);
  assert.equal(x.calls.session, 0);
});

test("07 invalid admin session denied", async () => {
  const x = setup({ principal: principal({ active: false }) });
  assert.equal(await x.auth.authenticateWrite(request()), null);
  assert.equal(x.calls.csrf, 0);
});

test("08 invalid CSRF denies write", async () => {
  const x = setup({ csrf: false });
  assert.equal(await x.auth.authenticateWrite(request()), null);
  assert.equal(x.calls.csrf, 1);
});

test("09 forged request admin fields ignored", async () => {
  const x = setup({ principal: null });
  const req = request();
  req.body = { role: "MASTER_ADMIN", active: true };
  req.headers["x-admin-role"] = "MASTER_ADMIN";
  assert.equal(await x.auth.authenticateWrite(req), null);
});

test("10 missing dependencies fail at startup", () => {
  assert.throws(() =>
    createRegistrationCloudAdminAuthIntegration({}),
    /DEPENDENCIES_REQUIRED/);
});

test("11 valid session cannot bypass CSRF", async () => {
  const x = setup({ csrf: { valid: true } });
  assert.equal(await x.auth.authenticateWrite(request()), null);
});

test("12 returned integration is immutable", () => {
  const x = setup();
  assert.equal(Object.isFrozen(x.auth), true);
});
