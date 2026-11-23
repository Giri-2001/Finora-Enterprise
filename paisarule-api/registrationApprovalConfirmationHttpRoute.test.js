"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Readable } = require("node:stream");

const {
  ROUTE,
  createApprovalConfirmationHttpRoute
} = require("./registrationApprovalConfirmationHttpRoute");

const id = "b530e5fd-68ec-4776-bff8-4c62b706c896";

async function call({
  enabled = true,
  method = "POST",
  url = ROUTE,
  body = { registrationIntentId: id },
  principal = {
    authenticated: true,
    role: "PAISARULE_ADMIN",
    canSendApprovalConfirmations: true
  },
  outcome = {
    success: true,
    status: "PROVIDER_ACCEPTED"
  }
} = {}) {
  let authCalls = 0;
  let sendCalls = 0;

  const handler = createApprovalConfirmationHttpRoute({
    enabled,
    async authenticateAdmin() {
      authCalls++;
      return principal;
    },
    async deliver() {
      sendCalls++;
      return outcome;
    }
  });

  const raw = typeof body === "string"
    ? body
    : JSON.stringify(body);

  const req = Readable.from([Buffer.from(raw)]);
  req.method = method;
  req.url = url;

  const result = {
    statusCode: null,
    body: null
  };

  const res = {
    writeHead(code) {
      result.statusCode = code;
    },
    end(value) {
      result.body = JSON.parse(value);
    }
  };

  await handler(req, res);

  return { ...result, authCalls, sendCalls };
}

test("Route disabled by default", async () => {
  const r = await call({ enabled: false });
  assert.equal(r.statusCode, 503);
  assert.equal(r.authCalls, 0);
  assert.equal(r.sendCalls, 0);
});

test("Only POST is accepted", async () => {
  const r = await call({ method: "GET" });
  assert.equal(r.statusCode, 405);
  assert.equal(r.sendCalls, 0);
});

test("Unknown route rejected", async () => {
  const r = await call({ url: "/invalid" });
  assert.equal(r.statusCode, 404);
});

test("Unauthorized admin cannot send", async () => {
  const r = await call({ principal: null });
  assert.equal(r.statusCode, 403);
  assert.equal(r.sendCalls, 0);
});

test("Review permission alone is insufficient", async () => {
  const r = await call({
    principal: {
      authenticated: true,
      role: "PAISARULE_ADMIN",
      canReviewRegistrations: true
    }
  });

  assert.equal(r.statusCode, 403);
  assert.equal(r.sendCalls, 0);
});

test("Invalid registration ID rejected", async () => {
  const r = await call({
    body: { registrationIntentId: "invalid" }
  });

  assert.equal(r.statusCode, 400);
  assert.equal(r.sendCalls, 0);
});

test("Caller cannot override recipient email", async () => {
  const r = await call({
    body: {
      registrationIntentId: id,
      email: "other@gmail.com"
    }
  });

  assert.equal(r.statusCode, 400);
  assert.equal(r.sendCalls, 0);
});

test("Authorized accepted delivery succeeds", async () => {
  const r = await call();

  assert.equal(r.statusCode, 200);
  assert.equal(r.body.status, "PROVIDER_ACCEPTED");
  assert.equal(r.sendCalls, 1);
});

test("Already claimed returns conflict", async () => {
  const r = await call({
    outcome: {
      success: false,
      status: "DELIVERY_ALREADY_CLAIMED_OR_UNCONFIRMED"
    }
  });

  assert.equal(r.statusCode, 409);
});

test("Uncertain provider outcome is not success", async () => {
  const r = await call({
    outcome: {
      success: false,
      status: "DELIVERY_UNCERTAIN"
    }
  });

  assert.equal(r.statusCode, 503);
  assert.equal(r.body.success, false);
});

test("Missing dependencies fail closed", () => {
  assert.throws(
    () => createApprovalConfirmationHttpRoute({
      enabled: true
    }),
    /TRUSTED_ROUTE_DEPENDENCIES_REQUIRED/
  );
});