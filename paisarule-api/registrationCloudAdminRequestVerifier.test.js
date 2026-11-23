"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createRegistrationCloudAdminRequestVerifier } =
  require("./registrationCloudAdminRequestVerifier");

const ID = "123e4567-e89b-42d3-a456-426614174000";
function principal() {
  return { role: "MASTER_ADMIN",
    adminId: "paisarule-master-admin",
    active: true, stepUpVerified: true, sessionId: ID };
}

function setup(overrides = {}) {
  const calls = { access: 0, session: 0, csrf: 0 };
  const options = {
    verifyAccess: async () => {
      calls.access++; return true;
    },
    readSessionToken: async () => "s".repeat(64),
    sessionService: { verifySession: async () => {
      calls.session++; return principal();
    } },
    verifyCsrf: async () => {
      calls.csrf++; return true;
    },
    ...overrides
  };
  return {
    verifier: createRegistrationCloudAdminRequestVerifier(options),
    calls
  };
}

test("01 valid read requires access and session", async () => {
  const x = setup();
  const result = await x.verifier.authenticateRead({});
  assert.equal(result.canReviewRegistrations, true);
  assert.equal(x.calls.access, 1);
  assert.equal(x.calls.session, 1);
  assert.equal(x.calls.csrf, 0);
});

test("02 valid write requires CSRF", async () => {
  const x = setup();
  assert.equal((await x.verifier.authenticateWrite({}))
    .reviewerId, "paisarule-master-admin");
  assert.equal(x.calls.csrf, 1);
});

test("03 missing dependencies rejected", () => {
  assert.throws(() =>
    createRegistrationCloudAdminRequestVerifier(),
    /DEPENDENCIES_REQUIRED/);
});

test("04 denied Access prevents session query", async () => {
  const x = setup({ verifyAccess: async () => false });
  assert.equal(await x.verifier.authenticateWrite({}), null);
  assert.equal(x.calls.session, 0);
});

test("05 missing session token rejected", async () => {
  const x = setup({ readSessionToken: async () => null });
  assert.equal(await x.verifier.authenticateRead({}), null);
  assert.equal(x.calls.session, 0);
});

test("06 inactive session denied", async () => {
  const x = setup({ sessionService: {
    verifySession: async () => ({...principal(), active: false})
  }});
  assert.equal(await x.verifier.authenticateWrite({}), null);
  assert.equal(x.calls.csrf, 0);
});

test("07 invalid CSRF prevents write", async () => {
  const x = setup({ verifyCsrf: async () => false });
  assert.equal(await x.verifier.authenticateWrite({}), null);
});

test("08 CSRF error fails closed", async () => {
  const x = setup({ verifyCsrf: async () => {
    throw Error("CSRF_UNAVAILABLE");
  }});
  assert.equal(await x.verifier.authenticateWrite({}), null);
});

test("09 forged client identity denied", async () => {
  const x = setup({ sessionService: {
    verifySession: async () => null
  }});
  assert.equal(await x.verifier.authenticateWrite({
    role: "MASTER_ADMIN",
    canReviewRegistrations: true,
    reviewerId: "paisarule-master-admin"
  }), null);
});

test("10 Access exception fails closed", async () => {
  const x = setup({ verifyAccess: async () => {
    throw Error("ACCESS_UNAVAILABLE");
  }});
  assert.equal(await x.verifier.authenticateRead({}), null);
});

test("11 Owner session rejected", async () => {
  const x = setup({ sessionService: {
    verifySession: async () => ({...principal(), role: "OWNER"})
  }});
  assert.equal(await x.verifier.authenticateWrite({}), null);
});

test("12 exact CSRF true required", async () => {
  const x = setup({ verifyCsrf: async () => ({valid: true}) });
  assert.equal(await x.verifier.authenticateWrite({}), null);
});
