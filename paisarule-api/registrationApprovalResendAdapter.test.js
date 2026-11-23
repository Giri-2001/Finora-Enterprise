"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createApprovalResendAdapter
} = require("./registrationApprovalResendAdapter");

const message = {
  to: "synthetic.test@gmail.com",
  subject: "PAISARULE - Registration Approved",
  text: "Your registration is APPROVED."
};

const messageId = "11111111-2222-4333-8444-555555555555";

test("Disabled adapter never calls provider", async () => {
  let calls = 0;

  const adapter = createApprovalResendAdapter({
    sender: "noreply@paisarule.com",
    async transportSendMail() {
      calls++;
      return { accepted: true, messageId };
    }
  });

  const result = await adapter.sendMail(message);

  assert.equal(result.accepted, false);
  assert.equal(calls, 0);
});

test("Trusted sender is attached to message", async () => {
  let sent;

  const adapter = createApprovalResendAdapter({
    enabled: true,
    sender: "noreply@paisarule.com",
    async transportSendMail(payload) {
      sent = payload;
      return { accepted: true, messageId };
    }
  });

  const result = await adapter.sendMail(message);

  assert.equal(result.accepted, true);
  assert.equal(result.messageId, messageId);
  assert.equal(sent.from, "noreply@paisarule.com");
  assert.equal(sent.to, message.to);
});

test("Foreign sender rejected", () => {
  assert.throws(
    () => createApprovalResendAdapter({
      sender: "noreply@finoraenterprise.com",
      transportSendMail: async () => ({ accepted: false })
    }),
    /VERIFIED_PAISARULE_SENDER_REQUIRED/
  );
});

test("Missing transport rejected", () => {
  assert.throws(
    () => createApprovalResendAdapter({
      sender: "noreply@paisarule.com"
    }),
    /TRUSTED_RESEND_TRANSPORT_REQUIRED/
  );
});

test("Provider rejection remains rejection", async () => {
  const adapter = createApprovalResendAdapter({
    enabled: true,
    sender: "noreply@paisarule.com",
    transportSendMail: async () => ({
      accepted: false
    })
  });

  const result = await adapter.sendMail(message);

  assert.equal(result.accepted, false);
});

test("Network uncertainty is preserved", async () => {
  const adapter = createApprovalResendAdapter({
    enabled: true,
    sender: "noreply@paisarule.com",
    async transportSendMail() {
      throw new Error("NETWORK_TIMEOUT");
    }
  });

  const result = await adapter.sendMail(message);

  assert.equal(result.accepted, false);
  assert.equal(result.uncertain, true);
});

test("Invalid message is rejected before transport", async () => {
  let calls = 0;

  const adapter = createApprovalResendAdapter({
    enabled: true,
    sender: "noreply@paisarule.com",
    async transportSendMail() {
      calls++;
      return { accepted: true, messageId };
    }
  });

  const result = await adapter.sendMail({
    subject: "Missing recipient",
    text: "Test"
  });

  assert.equal(result.accepted, false);
  assert.equal(calls, 0);
});