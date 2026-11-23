"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createCloudAdminEmailOtpAdapter } = require("./paisaruleCloudAdminEmailOtpAdapter");

const FROM = "noreply@paisarule.com";
const TO = "master@example.com";
const CODE = "654321";

function setup(mode = "success") {
  const state = { calls: 0, message: null };
  const sendMail = async (message) => {
    state.calls++;
    state.message = message;
    if (mode === "throw") throw Error("TEST_MAIL_FAILURE");
    if (mode === "reject") return { success: false };
    if (mode === "empty") return null;
    return { success: true };
  };
  const adapter = createCloudAdminEmailOtpAdapter({
    sendMail, fromAddress: FROM
  });
  return { state, adapter };
}

function validInput() {
  return { email: TO, otpCode: CODE, verified: true };
}

test("trusted mail transport required", () => {
  assert.throws(() => createCloudAdminEmailOtpAdapter({
    fromAddress: FROM
  }));
});

test("valid sender address required", () => {
  assert.throws(() => createCloudAdminEmailOtpAdapter({
    sendMail: async () => ({ success: true }),
    fromAddress: "invalid"
  }));
});

test("unverified email request denied", async () => {
  const h = setup();
  const r = await h.adapter.deliver({
    email: TO, otpCode: CODE, verified: false
  });
  assert.equal(r.success, false);
  assert.equal(h.state.calls, 0);
});

test("missing verification flag denied", async () => {
  const h = setup();
  const r = await h.adapter.deliver({
    email: TO, otpCode: CODE
  });
  assert.equal(r.success, false);
  assert.equal(h.state.calls, 0);
});

test("malformed recipient email denied", async () => {
  const h = setup();
  const r = await h.adapter.deliver({
    email: "not-an-email", otpCode: CODE, verified: true
  });
  assert.equal(r.success, false);
  assert.equal(h.state.calls, 0);
});

test("short OTP cannot be delivered", async () => {
  const h = setup();
  const r = await h.adapter.deliver({
    email: TO, otpCode: "12345", verified: true
  });
  assert.equal(r.success, false);
  assert.equal(h.state.calls, 0);
});

test("non-numeric OTP cannot be delivered", async () => {
  const h = setup();
  const r = await h.adapter.deliver({
    email: TO, otpCode: "12AB56", verified: true
  });
  assert.equal(r.success, false);
  assert.equal(h.state.calls, 0);
});

test("valid request creates correct Admin email", async () => {
  const h = setup();
  const r = await h.adapter.deliver(validInput());
  assert.equal(r.success, true);
  assert.equal(h.state.calls, 1);
  assert.equal(h.state.message.from, FROM);
  assert.equal(h.state.message.to, TO);
  assert.match(h.state.message.subject, /Master Admin Login OTP/);
  assert.ok(h.state.message.text.includes(CODE));
  assert.match(h.state.message.text, /5 minutes/);
  assert.match(h.state.message.text, /Do not share/);
});

test("transport rejection does not report success", async () => {
  const h = setup("reject");
  const r = await h.adapter.deliver(validInput());
  assert.equal(r.success, false);
  assert.equal(h.state.calls, 1);
});

test("empty transport receipt fails closed", async () => {
  const h = setup("empty");
  const r = await h.adapter.deliver(validInput());
  assert.equal(r.success, false);
});

test("transport exception fails closed", async () => {
  const h = setup("throw");
  const r = await h.adapter.deliver(validInput());
  assert.equal(r.success, false);
  assert.equal(h.state.calls, 1);
});

test("empty delivery input denied", async () => {
  const h = setup();
  const r = await h.adapter.deliver();
  assert.equal(r.success, false);
  assert.equal(h.state.calls, 0);
});