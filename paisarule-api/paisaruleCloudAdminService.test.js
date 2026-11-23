"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createCloudAdminService
} = require("./paisaruleCloudAdminService");

const token = "a".repeat(64);
const id = "123e4567-e89b-42d3-a456-426614174000";

function request(method, path, body) {
  return {
    method,
    path,
    body,
    headers: {
      authorization: "Bearer " + token
    }
  };
}

function harness(options = {}) {
  const state = {
    verified: 0,
    pending: 0,
    history: 0
  };

  const pool = {
    query: async () => {
      throw new Error("UNEXPECTED_SQL");
    },
    connect: async () => {
      throw new Error("UNEXPECTED_DB_CONNECTION");
    }
  };

  const sessions = {
    verifySession: async () => {
      state.verified++;

      if (options.session === null) {
        return null;
      }

      return options.session || {
        role: "MASTER_ADMIN",
        adminId: "master-admin",
        sessionId: "session-test",
        active: true,
        stepUpVerified: true
      };
    }
  };

  const reads = {
    listPending: async () => {
      state.pending++;
      return [{ registrationIntentId: id }];
    },
    listHistory: async () => {
      state.history++;
      return [{ registrationIntentId: id }];
    }
  };

  return {
    state,
    service: createCloudAdminService(
      pool,
      { sessions, reads }
    )
  };
}

test("missing database pool denied", () => {
  assert.throws(() => createCloudAdminService(null));
});

test("missing bearer denied before reads", async () => {
  const h = harness();

  const response = await h.service.dispatch({
    method: "GET",
    path: "/admin/v1/applications/pending",
    headers: {}
  });

  assert.equal(response.status, 401);
  assert.equal(h.state.verified, 0);
  assert.equal(h.state.pending, 0);
});

test("unverified session cannot read pending", async () => {
  const h = harness({ session: null });

  const response = await h.service.dispatch(
    request("GET", "/admin/v1/applications/pending")
  );

  assert.equal(response.status, 403);
  assert.equal(h.state.verified, 1);
  assert.equal(h.state.pending, 0);
});

test("Owner session cannot access Admin history", async () => {
  const h = harness({
    session: {
      role: "OWNER",
      adminId: "owner",
      sessionId: "owner-session",
      active: true
    }
  });

  const response = await h.service.dispatch(
    request("GET", "/admin/v1/applications/history")
  );

  assert.equal(response.status, 403);
  assert.equal(h.state.history, 0);
});

test("verified Admin reads pending registrations", async () => {
  const h = harness();

  const response = await h.service.dispatch(
    request("GET", "/admin/v1/applications/pending")
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.count, 1);
  assert.equal(h.state.pending, 1);
});

test("verified Admin reads registration history", async () => {
  const h = harness();

  const response = await h.service.dispatch(
    request("GET", "/admin/v1/applications/history")
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.count, 1);
  assert.equal(h.state.history, 1);
});

test("review writes remain disabled", async () => {
  const h = harness();

  const response = await h.service.dispatch(
    request(
      "POST",
      "/admin/v1/applications/review",
      {
        registrationIntentId: id,
        decision: "APPROVED"
      }
    )
  );

  assert.equal(response.status, 503);
  assert.equal(h.state.pending, 0);
  assert.equal(h.state.history, 0);
});

test("revoked Admin session cannot read", async () => {
  const h = harness({
    session: {
      role: "MASTER_ADMIN",
      adminId: "master-admin",
      sessionId: "revoked-session",
      active: false
    }
  });

  const response = await h.service.dispatch(
    request("GET", "/admin/v1/applications/pending")
  );

  assert.equal(response.status, 403);
  assert.equal(h.state.pending, 0);
});