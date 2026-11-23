"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Readable } = require("node:stream");

const {
  ROUTE,
  createRegistrationAdminReviewHttpRoute
} = require("./registrationAdminReviewHttpRoute");

const ID = "123e4567-e89b-42d3-a456-426614174000";

function setup({
  authorized = true,
  result,
  fail = false
} = {}) {
  const calls = [];
  const pool = { async connect() {
    throw new Error("REAL_DB_FORBIDDEN");
  } };

  const handle = createRegistrationAdminReviewHttpRoute({
    pool,
    authenticateAdmin: async () =>
      authorized ? {
        authenticated: true,
        role: "PAISARULE_ADMIN",
        canReviewRegistrations: true,
        reviewerId: "PAISARULE_LOCAL_ADMIN"
      } : null,
    review: async (args) => {
      calls.push(args);
      if (fail) throw new Error("SENSITIVE_SQL_ERROR");
      return result === undefined ? {
        success: true,
        status: args.decision,
        registrationIntentId: args.registrationIntentId,
        reviewedAt: "2026-11-20T12:00:00Z"
      } : result;
    }
  });

  async function call({
    method = "POST",
    url = ROUTE,
    body = {
      registrationIntentId: ID,
      decision: "APPROVED"
    },
    contentType = "application/json"
  } = {}) {
    const input = typeof body === "string"
      ? body : JSON.stringify(body);

    const req = Readable.from([Buffer.from(input)]);
    req.method = method;
    req.url = url;
    req.headers = { "content-type": contentType };

    const response = {
      status: 0,
      headers: {},
      body: null
    };

    const res = {
      writeHead(status, headers) {
        response.status = status;
        response.headers = headers;
      },
      end(value) {
        response.body = JSON.parse(value);
      }
    };

    await handle(req, res);
    return response;
  }

  return { calls, call };
}

test("unauthenticated request never invokes review", async () => {
  const f = setup({ authorized: false });
  const r = await f.call();
  assert.equal(r.status, 403);
  assert.equal(f.calls.length, 0);
});

test("approved decision uses verified Admin identity", async () => {
  const f = setup();
  const r = await f.call({
    body: {
      registrationIntentId: ID,
      decision: "APPROVED",
      reviewerId: "FORGED_CLIENT_REVIEWER"
    }
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "APPROVED");
  assert.equal(f.calls[0].reviewerId, "PAISARULE_LOCAL_ADMIN");
  assert.equal(f.calls[0].authorized, true);
  assert.equal(r.headers["Cache-Control"], "no-store");
});

test("rejection requires a meaningful reason", async () => {
  const f = setup();
  const invalid = await f.call({
    body: {
      registrationIntentId: ID,
      decision: "REJECTED",
      reason: "short"
    }
  });
  assert.equal(invalid.status, 400);
  assert.equal(f.calls.length, 0);

  const valid = await f.call({
    body: {
      registrationIntentId: ID,
      decision: "REJECTED",
      reason: "Missing required business documents"
    }
  });
  assert.equal(valid.status, 200);
  assert.equal(f.calls[0].decision, "REJECTED");
});

test("GET and unexpected URLs do not review", async () => {
  const f = setup();
  assert.equal((await f.call({ method: "GET" })).status, 405);
  assert.equal((await f.call({ url: ROUTE + "?x=1" })).status, 404);
  assert.equal(f.calls.length, 0);
});

test("invalid JSON and content type rejected", async () => {
  const f = setup();
  assert.equal((await f.call({ body: "{" })).status, 400);
  assert.equal((await f.call({
    contentType: "text/plain"
  })).status, 415);
  assert.equal(f.calls.length, 0);
});

test("oversized request rejected", async () => {
  const f = setup();
  const r = await f.call({ body: "x".repeat(3000) });
  assert.equal(r.status, 413);
  assert.equal(f.calls.length, 0);
});

test("not found and previously reviewed have distinct statuses", async () => {
  const missing = setup({
    result: { success: false, status: "NOT_FOUND" }
  });
  assert.equal((await missing.call()).status, 404);

  const reviewed = setup({
    result: { success: false, status: "ALREADY_REVIEWED" }
  });
  assert.equal((await reviewed.call()).status, 409);
});

test("database failure is sanitized", async () => {
  const f = setup({ fail: true });
  const r = await f.call();
  assert.equal(r.status, 500);
  assert.equal(r.body.error, "REVIEW_SERVICE_UNAVAILABLE");
  assert.doesNotMatch(JSON.stringify(r.body), /SENSITIVE_SQL_ERROR/);
});

test("invalid decision and invalid ID denied", async () => {
  const f = setup();
  assert.equal((await f.call({
    body: { registrationIntentId: ID, decision: "PENDING" }
  })).status, 400);
  assert.equal((await f.call({
    body: { registrationIntentId: "wrong", decision: "APPROVED" }
  })).status, 400);
  assert.equal(f.calls.length, 0);
});