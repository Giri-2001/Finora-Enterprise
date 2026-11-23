"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { dispatchCloudAdmin } =
  require("./paisaruleCloudAdminCore");

const token = "a".repeat(32);
const uuid = "123e4567-e89b-42d3-a456-426614174000";

function deps() {
  return {
    verifySession: async () => ({
      role: "MASTER_ADMIN",
      adminId: "test-admin",
      sessionId: "test-session",
      active: true,
      stepUpVerified: true
    }),
    listPending: async () => [{ registrationIntentId: uuid }],
    listHistory: async () => [],
    reviewApplication: async input => ({
      registrationIntentId: input.registrationIntentId,
      status: input.decision
    })
  };
}

function req(method, path, body, query) {
  return {
    method,
    path,
    body,
    query,
    headers: { authorization: "Bearer " + token }
  };
}

test("unconfigured backend fails closed", async () => {
  const result = await dispatchCloudAdmin(
    req("GET", "/admin/v1/applications/pending"),
    {}
  );
  assert.equal(result.status, 503);
});

test("missing bearer token denied", async () => {
  const input = req("GET", "/admin/v1/applications/pending");
  input.headers = {};
  const result = await dispatchCloudAdmin(input, deps());
  assert.equal(result.status, 401);
});

test("owner cannot impersonate master admin", async () => {
  const d = deps();
  d.verifySession = async () => ({
    role: "OWNER",
    adminId: "owner",
    sessionId: "s",
    active: true
  });

  const result = await dispatchCloudAdmin(
    req("GET", "/admin/v1/applications/pending"),
    d
  );

  assert.equal(result.status, 403);
});

test("pending list returns shared cloud records", async () => {
  const result = await dispatchCloudAdmin(
    req("GET", "/admin/v1/applications/pending"),
    deps()
  );
  assert.equal(result.status, 200);
  assert.equal(result.body.count, 1);
});

test("history supports status filtering", async () => {
  const result = await dispatchCloudAdmin(
    req(
      "GET",
      "/admin/v1/applications/history",
      null,
      { status: "APPROVED" }
    ),
    deps()
  );
  assert.equal(result.status, 200);
  assert.equal(result.body.status, "APPROVED");
});

test("approval requires server step-up", async () => {
  const d = deps();
  let writes = 0;

  d.verifySession = async () => ({
    role: "MASTER_ADMIN",
    adminId: "admin",
    sessionId: "session",
    active: true,
    stepUpVerified: false
  });

  d.reviewApplication = async () => {
    writes += 1;
  };

  const result = await dispatchCloudAdmin(
    req("POST", "/admin/v1/applications/review", {
      registrationIntentId: uuid,
      decision: "APPROVED"
    }),
    d
  );

  assert.equal(result.status, 403);
  assert.equal(writes, 0);
});

test("valid approval delegates once", async () => {
  const d = deps();
  let writes = 0;

  d.reviewApplication = async input => {
    writes += 1;
    return {
      registrationIntentId: input.registrationIntentId,
      status: input.decision
    };
  };

  const result = await dispatchCloudAdmin(
    req("POST", "/admin/v1/applications/review", {
      registrationIntentId: uuid,
      decision: "APPROVED"
    }),
    d
  );

  assert.equal(result.status, 200);
  assert.equal(writes, 1);
});

test("rejection requires reason", async () => {
  const result = await dispatchCloudAdmin(
    req("POST", "/admin/v1/applications/review", {
      registrationIntentId: uuid,
      decision: "REJECTED",
      reason: "short"
    }),
    deps()
  );

  assert.equal(result.status, 400);
});

test("inactive session denied", async () => {
  const d = deps();
  d.verifySession = async () => ({
    role: "MASTER_ADMIN",
    adminId: "admin",
    sessionId: "session",
    active: false
  });

  const result = await dispatchCloudAdmin(
    req("GET", "/admin/v1/applications/history"),
    d
  );

  assert.equal(result.status, 403);
});