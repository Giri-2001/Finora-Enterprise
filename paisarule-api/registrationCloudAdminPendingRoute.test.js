"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createRegistrationCloudAdminPendingRoute } =
  require("./registrationCloudAdminPendingRoute");

const ROUTE = "/registration/admin/applications/pending";

function response() {
  return {
    status: null, payload: null, writableEnded: false,
    setHeader() {},
    writeHead(status) { this.status = status; },
    end(body) {
      this.writableEnded = true;
      this.payload = body;
    }
  };
}

function request(url = ROUTE) {
  return { method: "GET", url, headers: { host: "durgiri.admin.paisarule.com" } };
}

test("01 disabled by default", async () => {
  const handler = createRegistrationCloudAdminPendingRoute();
  const res = response();
  assert.equal(await handler(request(), res), true);
  assert.equal(res.status, 503);
});

test("02 unrelated route ignored", async () => {
  const handler = createRegistrationCloudAdminPendingRoute();
  const res = response();
  assert.equal(await handler(request("/other"), res), false);
  assert.equal(res.status, null);
});

test("03 enabled route requires trusted dependencies", () => {
  assert.throws(() =>
    createRegistrationCloudAdminPendingRoute({ enabled: true }),
    /DEPENDENCIES_REQUIRED/);
});

test("04 missing read authenticator denied at startup", () => {
  assert.throws(() =>
    createRegistrationCloudAdminPendingRoute({
      enabled: true, pool: { connect() {} },
      registrationAuth: { authenticateWrite() {} }
    }), /DEPENDENCIES_REQUIRED/);
});

test("05 unauthorized admin never queries database", async () => {
  let queried = 0;
  let verified = 0;
  const handler = createRegistrationCloudAdminPendingRoute({
    enabled: true,
    pool: { connect() { queried++; throw Error("DB_CALLED"); } },
    registrationAuth: {
      async authenticateRead() { verified++; return null; }
    }
  });
  const res = response();
  assert.equal(await handler(request(), res), true);
  assert.equal(verified, 1);
  assert.equal(queried, 0);
  assert.notEqual(res.status, 200);
});
