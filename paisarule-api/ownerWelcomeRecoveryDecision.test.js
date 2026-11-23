"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  decideOwnerWelcomeRecovery
} = require("./ownerWelcomeRecoveryDecision");

function decide(overrides = {}) {
  return decideOwnerWelcomeRecovery({
    approvalStatus: "APPROVED",
    deliveryStatus: "NOT_SENT",
    invitationExpired: false,
    invitationConsumed: false,
    invitationRevoked: false,
    ...overrides
  });
}

test("NOT_SENT does not resend lost raw token", () => {
  const x = decide();
  assert.equal(
    x.status,
    "INVITATION_TOKEN_NOT_RECOVERABLE"
  );
  assert.equal(x.automaticResendAllowed, false);
});

test("SENDING requires provider reconciliation", () => {
  const x = decide({
    deliveryStatus: "SENDING"
  });
  assert.equal(x.action, "RECONCILE_PROVIDER_RECEIPT");
  assert.equal(x.automaticResendAllowed, false);
});

test("uncertain delivery cannot be called successful", () => {
  const x = decide({
    deliveryStatus: "DELIVERY_UNCERTAIN"
  });
  assert.equal(x.status, "DELIVERY_OUTCOME_UNKNOWN");
});

test("provider acceptance never triggers duplicate mail", () => {
  const x = decide({
    deliveryStatus: "PROVIDER_ACCEPTED"
  });
  assert.equal(x.action, "NO_AUTOMATIC_RESEND");
});

test("known delivery failure needs secure recovery", () => {
  const x = decide({
    deliveryStatus: "DELIVERY_FAILED"
  });
  assert.equal(x.action, "SECURE_RECOVERY_REQUIRED");
});

test("expired invitation needs secure reissuance", () => {
  const x = decide({
    invitationExpired: true
  });
  assert.equal(x.action, "SECURE_REISSUANCE_REQUIRED");
  assert.equal(x.automaticTokenRotationAllowed, false);
});

test("consumed invitation needs no delivery", () => {
  const x = decide({
    invitationConsumed: true
  });
  assert.equal(x.action, "NO_DELIVERY_REQUIRED");
});

test("revoked invitation cannot be resent", () => {
  const x = decide({
    invitationRevoked: true
  });
  assert.equal(x.action, "BLOCK_AND_INVESTIGATE");
});

test("unapproved registration cannot receive welcome", () => {
  const x = decide({
    approvalStatus: "PENDING"
  });
  assert.equal(x.action, "DO_NOT_DELIVER");
});

test("invalid states fail closed", () => {
  const x = decide({
    deliveryStatus: "UNKNOWN"
  });
  assert.equal(x.action, "BLOCK_AND_INVESTIGATE");
});

test("recovery decisions never authorize token rotation", () => {
  for (const deliveryStatus of [
    "NOT_SENT",
    "SENDING",
    "PROVIDER_ACCEPTED",
    "DELIVERY_FAILED",
    "DELIVERY_UNCERTAIN"
  ]) {
    const x = decide({ deliveryStatus });
    assert.equal(x.automaticResendAllowed, false);
    assert.equal(x.automaticTokenRotationAllowed, false);
  }
});