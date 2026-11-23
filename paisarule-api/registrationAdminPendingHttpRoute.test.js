"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationAdminPendingHttpRoute
} = require("./registrationAdminPendingHttpRoute");

function response() {
  return {
    headers: {},
    writableEnded: false,
    statusCode: 0,
    setHeader(key, value) {
      this.headers[key] = value;
    },
    end(value) {
      this.body = JSON.parse(value);
      this.writableEnded = true;
    }
  };
}

function makePool(rows = []) {
  const state = { queries: 0, releases: 0, connects: 0 };

  const pool = {
    async connect() {
      state.connects++;
      return {
        async query() {
          state.queries++;
          return { rows };
        },
        release() {
          state.releases++;
        }
      };
    }
  };

  return { pool, state };
}

const admin = {
  authenticated: true,
  role: "PAISARULE_ADMIN",
  canReviewRegistrations: true
};

test("requires a server authenticator", () => {
  const { pool } = makePool();

  assert.throws(() => {
    createRegistrationAdminPendingHttpRoute({ pool });
  }, /ADMIN_AUTHENTICATOR_REQUIRED/);
});

test("rejects unauthenticated request before DB access", async () => {
  const { pool, state } = makePool();

  const handle = createRegistrationAdminPendingHttpRoute({
    pool,
    authenticateAdmin: async () => null
  });

  const res = response();
  await handle({ method: "GET" }, res);

  assert.equal(res.statusCode, 401);
  assert.equal(state.connects, 0);
});

test("denies insufficient permissions before DB access", async () => {
  const { pool, state } = makePool();

  const handle = createRegistrationAdminPendingHttpRoute({
    pool,
    authenticateAdmin: async () => ({
      authenticated: true,
      role: "OWNER",
      canReviewRegistrations: false
    })
  });

  const res = response();
  await handle({ method: "GET" }, res);

  assert.equal(res.statusCode, 403);
  assert.equal(state.connects, 0);
});

test("authorized admin reads pending applications", async () => {
  const { pool, state } = makePool();

  const handle = createRegistrationAdminPendingHttpRoute({
    pool,
    authenticateAdmin: async () => admin
  });

  const res = response();
  await handle({ method: "GET" }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.deepEqual(res.body.applications, []);
  assert.equal(res.headers["Cache-Control"], "no-store");
  assert.equal(state.connects, 1);
  assert.equal(state.releases, 1);
});

test("POST cannot read or modify applications", async () => {
  const { pool, state } = makePool();

  const handle = createRegistrationAdminPendingHttpRoute({
    pool,
    authenticateAdmin: async () => admin
  });

  const res = response();
  await handle({ method: "POST" }, res);

  assert.equal(res.statusCode, 405);
  assert.equal(state.connects, 0);
});

test("database failure does not leak details", async () => {
  const pool = {
    async connect() {
      throw new Error("PRIVATE_DATABASE_DETAILS");
    }
  };

  const handle = createRegistrationAdminPendingHttpRoute({
    pool,
    authenticateAdmin: async () => admin
  });

  const res = response();
  await handle({ method: "GET" }, res);

  assert.equal(res.statusCode, 503);
  assert.doesNotMatch(
    JSON.stringify(res.body),
    /PRIVATE_DATABASE_DETAILS/
  );
});