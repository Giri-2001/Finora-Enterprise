"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(
  path.join(__dirname, "paisaruleCloudAdminAuthenticationGateway.js"),
  "utf8"
);
const TOKEN = "a".repeat(64);
const COOKIE = "__Host-pr_admin_session=" + TOKEN;
const UUID = "123e4567-e89b-42d3-a456-426614174000";

function loadGateway(state) {
  const module = { exports: {} };
  function fakeRequire(name) {
    if (!name.startsWith(".")) return require(name);
    if (name === "./registrationCloudAdminAuthIntegration") {
      return require(name);
    }
    return new Proxy({}, { get(_target, key) {
      if (key === "createCloudAdminAccessIntegration") {
        return () => ({ verifyAccess: async () => {
          state.access++; return state.allowAccess;
        }});
      }
      if (key === "createCloudAdminCsrfService") {
        return () => ({
          verifyCsrf: async () => {
            state.csrf++; return state.allowCsrf;
          },
          issue: async () => ({ success: false })
        });
      }
      if (typeof key === "string" && key.startsWith("create")) {
        return () => async () => false;
      }
      return "/test/" + String(key);
    }});
  }
  const wrapper = vm.runInNewContext(
    "(function(require,module,exports){" + source + "\n})",
    { Buffer, process, console, setTimeout, clearTimeout }
  );
  wrapper(fakeRequire, module, module.exports);
  return module.exports;
}

function setup() {
  const state = { access: 0, csrf: 0, session: 0,
    allowAccess: true, allowCsrf: true };
  const gateway = loadGateway(state);
  const service = {
    verifySession: async () => {
      state.session++;
      return { role: "MASTER_ADMIN",
        adminId: "paisarule-master-admin",
        active: true, stepUpVerified: true, sessionId: UUID };
    },
    disconnect: async () => true
  };
  const handler = gateway.createCloudAdminAuthenticationGateway({
    enabled: true,
    teamName: "test", audience: "test",
    allowedEmail: "test@example.com",
    flow: { verifyAndLogin: async () => null,
      sendOtp: async () => null },
    sessionService: service,
    csrfSecret: Buffer.alloc(32, 7),
    rateLimit: async () => true
  });
  return { state, handler };
}

test("01 disabled Gateway has no registration authorization", () => {
  const state = { access: 0, csrf: 0, session: 0 };
  const factory = loadGateway(state);
  const handler = factory.createCloudAdminAuthenticationGateway({
    enabled: false
  });
  assert.equal(handler.registrationAuth, undefined);
});

test("02 enabled Gateway exposes internal auth", () => {
  const { handler } = setup();
  assert.equal(typeof handler.registrationAuth.authenticateRead,
    "function");
  assert.equal(typeof handler.registrationAuth.authenticateWrite,
    "function");
  assert.equal(Object.keys(handler).includes("registrationAuth"),
    false);
});

test("03 verified read uses shared services", async () => {
  const { handler, state } = setup();
  const result = await handler.registrationAuth.authenticateRead({
    headers: { cookie: COOKIE }
  });
  assert.equal(result.reviewerId, "paisarule-master-admin");
  assert.equal(state.access, 1);
  assert.equal(state.session, 1);
  assert.equal(state.csrf, 0);
});

test("04 verified write requires shared CSRF", async () => {
  const { handler, state } = setup();
  state.allowCsrf = false;
  const result = await handler.registrationAuth.authenticateWrite({
    headers: { cookie: COOKIE }
  });
  assert.equal(result, null);
  assert.equal(state.csrf, 1);
});

test("05 Access denial prevents session verification", async () => {
  const { handler, state } = setup();
  state.allowAccess = false;
  const result = await handler.registrationAuth.authenticateRead({
    headers: { cookie: COOKIE }
  });
  assert.equal(result, null);
  assert.equal(state.session, 0);
});
