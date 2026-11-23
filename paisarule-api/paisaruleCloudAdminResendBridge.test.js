"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createCloudAdminResendBridge } =
  require("./paisaruleCloudAdminResendBridge");

const FROM = "noreply@paisarule.com";
const TO = "test@example.com";

function setup(mode = "accepted", enabled = true) {
  let calls = 0;
  let last = null;
  const bridge = createCloudAdminResendBridge({
    enabled, sender: FROM,
    transportSendMail: async (message) => {
      calls++;
      last = message;
      if (mode === "throw") throw Error("MOCK_FAILURE");
      if (mode === "uncertain") return { uncertain: true };
      if (mode === "rejected") return { accepted: false };
      if (mode === "noId") return { accepted: true };
      return { accepted: true, messageId: "mock-id-1" };
    }
  });
  return { bridge, get calls() { return calls; },
    get last() { return last; } };
}

function input() {
  return { email: TO, otpCode: "654321", verified: true };
}

test("transport dependency is mandatory", () => {
  assert.throws(() => createCloudAdminResendBridge({ sender: FROM }));
});

test("PAISARULE sender domain required", () => {
  assert.throws(() => createCloudAdminResendBridge({
    sender: "other@example.com",
    transportSendMail: async () => ({ accepted: true })
  }));
});

test("disabled by default", async () => {
  const h = setup("accepted", false);
  const r = await h.bridge.deliver(input());
  assert.equal(r.success, false);
  assert.equal(h.calls, 0);
});

test("accepted receipt maps to Admin success", async () => {
  const h = setup();
  const r = await h.bridge.deliver(input());
  assert.equal(r.success, true);
  assert.equal(h.calls, 1);
  assert.equal(h.last.from, FROM);
  assert.equal(h.last.to, TO);
  assert.match(h.last.subject, /Master Admin Login OTP/);
});

test("rejected provider receipt fails closed", async () => {
  const h = setup("rejected");
  assert.equal((await h.bridge.deliver(input())).success, false);
});

test("uncertain provider outcome is not success", async () => {
  const h = setup("uncertain");
  assert.equal((await h.bridge.deliver(input())).success, false);
});

test("missing provider message ID is rejected", async () => {
  const h = setup("noId");
  assert.equal((await h.bridge.deliver(input())).success, false);
});

test("provider exception is not success", async () => {
  const h = setup("throw");
  assert.equal((await h.bridge.deliver(input())).success, false);
});

test("unverified input cannot use transport", async () => {
  const h = setup();
  const r = await h.bridge.deliver({
    email: TO, otpCode: "654321", verified: false
  });
  assert.equal(r.success, false);
  assert.equal(h.calls, 0);
});

test("invalid OTP cannot use transport", async () => {
  const h = setup();
  const r = await h.bridge.deliver({
    email: TO, otpCode: "123", verified: true
  });
  assert.equal(r.success, false);
  assert.equal(h.calls, 0);
});