"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createApprovalConfirmationDelivery
} = require("./registrationApprovalConfirmationDelivery");

const id = "b530e5fd-68ec-4776-bff8-4c62b706c896";
const messageId = "11111111-2222-4333-8444-555555555555";

function fixture(overrides = {}) {
  const calls = {
    load: 0,
    claim: 0,
    send: 0,
    finalize: 0
  };

  let claimed = false;
  let terminal = null;
  let sentMessage = null;

  const defaults = {
    enabled: true,

    async loadApprovedRegistration() {
      calls.load++;

      return {
        registrationIntentId: id,
        approvalStatus: "APPROVED",
        businessName: "Test Business",
        ownerName: "Test Owner",
        email: "synthetic.test@gmail.com"
      };
    },

    async claimConfirmation() {
      calls.claim++;

      if (claimed) return false;
      claimed = true;
      return true;
    },

    async sendMail(message) {
      calls.send++;
      sentMessage = message;

      return {
        accepted: true,
        messageId
      };
    },

    async finalizeConfirmation(input) {
      calls.finalize++;
      terminal = input;
      return true;
    }
  };

  const service = createApprovalConfirmationDelivery({
    ...defaults,
    ...overrides
  });

  return {
    service,
    calls,
    get terminal() { return terminal; },
    get sentMessage() { return sentMessage; }
  };
}

test("Disabled gate prevents all operations", async () => {
  const f = fixture({ enabled: false });
  const r = await f.service.deliver({
    authorized: true,
    registrationIntentId: id
  });

  assert.equal(r.status, "DELIVERY_DISABLED");
  assert.equal(f.calls.send, 0);
});

test("Admin authorization is mandatory", async () => {
  const f = fixture();
  const r = await f.service.deliver({
    authorized: false,
    registrationIntentId: id
  });

  assert.equal(r.status, "ADMIN_AUTHORIZATION_REQUIRED");
  assert.equal(f.calls.load, 0);
});

test("Pending registration cannot send", async () => {
  const f = fixture({
    async loadApprovedRegistration() {
      return {
        registrationIntentId: id,
        approvalStatus: "PENDING",
        businessName: "Test Business",
        ownerName: "Test Owner",
        email: "synthetic.test@gmail.com"
      };
    }
  });

  const r = await f.service.deliver({
    authorized: true,
    registrationIntentId: id
  });

  assert.equal(r.status, "APPROVED_RECIPIENT_NOT_VERIFIED");
  assert.equal(f.calls.send, 0);
});

test("Approved owner sends exactly once", async () => {
  const f = fixture();

  const first = await f.service.deliver({
    authorized: true,
    registrationIntentId: id
  });

  const second = await f.service.deliver({
    authorized: true,
    registrationIntentId: id
  });

  assert.equal(first.status, "PROVIDER_ACCEPTED");
  assert.equal(second.status,
    "DELIVERY_ALREADY_CLAIMED_OR_UNCONFIRMED");

  assert.equal(f.calls.send, 1);
  assert.equal(f.terminal.nextStatus, "PROVIDER_ACCEPTED");
  assert.equal(f.terminal.providerMessageId, messageId);
  assert.match(f.sentMessage.text, /APPROVED/);
  assert.doesNotMatch(
    f.sentMessage.text,
    /setup-password|token=/i
  );
});

test("Provider rejection is terminal", async () => {
  const f = fixture({
    async sendMail() {
      return { accepted: false };
    }
  });

  const r = await f.service.deliver({
    authorized: true,
    registrationIntentId: id
  });

  assert.equal(r.status, "DELIVERY_FAILED");
  assert.equal(f.terminal.nextStatus, "DELIVERY_FAILED");
});

test("Network uncertainty is never auto-retried", async () => {
  let sends = 0;

  const f = fixture({
    async sendMail() {
      sends++;
      throw new Error("NETWORK_TIMEOUT");
    }
  });

  const first = await f.service.deliver({
    authorized: true,
    registrationIntentId: id
  });

  const second = await f.service.deliver({
    authorized: true,
    registrationIntentId: id
  });

  assert.equal(first.status, "DELIVERY_UNCERTAIN");
  assert.equal(second.status,
    "DELIVERY_ALREADY_CLAIMED_OR_UNCONFIRMED");

  assert.equal(sends, 1);
});

test("Failed claim prevents send", async () => {
  const f = fixture({
    async claimConfirmation() {
      return false;
    }
  });

  const r = await f.service.deliver({
    authorized: true,
    registrationIntentId: id
  });

  assert.equal(r.status,
    "DELIVERY_ALREADY_CLAIMED_OR_UNCONFIRMED");
  assert.equal(f.calls.send, 0);
});

test("Unconfirmed persistence never claims success", async () => {
  const f = fixture({
    async finalizeConfirmation() {
      return false;
    }
  });

  const r = await f.service.deliver({
    authorized: true,
    registrationIntentId: id
  });

  assert.equal(r.success, false);
  assert.equal(r.status, "DELIVERY_STATE_UNCONFIRMED");
});

test("Concurrent calls cannot both send", async () => {
  const f = fixture();

  const results = await Promise.all([
    f.service.deliver({
      authorized: true,
      registrationIntentId: id
    }),
    f.service.deliver({
      authorized: true,
      registrationIntentId: id
    })
  ]);

  assert.equal(f.calls.send, 1);
  assert.equal(
    results.filter(r => r.success).length,
    1
  );
});

test("Trusted dependencies are required", () => {
  assert.throws(
    () => createApprovalConfirmationDelivery({
      enabled: true
    }),
    /TRUSTED_DELIVERY_DEPENDENCY_REQUIRED/
  );
});