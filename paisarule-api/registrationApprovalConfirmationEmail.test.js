"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createApprovalConfirmationEmail
} = require("./registrationApprovalConfirmationEmail");

const valid = {
  approvalStatus: "APPROVED",
  businessName: "Test Business",
  ownerName: "Test Owner"
};

test("Approved registration creates confirmation", () => {
  const result = createApprovalConfirmationEmail(valid);

  assert.match(result.subject, /PAISARULE/);
  assert.match(result.text, /Test Business/);
  assert.match(result.text, /Test Owner/);
  assert.match(result.text, /APPROVED/);
  assert.equal(Object.isFrozen(result), true);
});

test("Pending registration cannot generate email", () => {
  assert.throws(
    () => createApprovalConfirmationEmail({
      ...valid,
      approvalStatus: "PENDING"
    }),
    /APPROVED_STATUS_REQUIRED/
  );
});

test("Rejected registration cannot generate email", () => {
  assert.throws(
    () => createApprovalConfirmationEmail({
      ...valid,
      approvalStatus: "REJECTED"
    }),
    /APPROVED_STATUS_REQUIRED/
  );
});

test("Missing owner or business is rejected", () => {
  assert.throws(
    () => createApprovalConfirmationEmail({
      ...valid,
      ownerName: ""
    })
  );

  assert.throws(
    () => createApprovalConfirmationEmail({
      ...valid,
      businessName: ""
    })
  );
});

test("Header and markup injection rejected", () => {
  assert.throws(
    () => createApprovalConfirmationEmail({
      ...valid,
      ownerName: "Test\r\nBCC: attacker@example.com"
    })
  );

  assert.throws(
    () => createApprovalConfirmationEmail({
      ...valid,
      businessName: "<script>alert(1)</script>"
    })
  );
});

test("No broken setup link or credentials", () => {
  const result = createApprovalConfirmationEmail(valid);

  assert.doesNotMatch(
    result.text,
    /https?:\/\/\S*setup|setup-password|token=|temporary password/i
  );

  assert.doesNotMatch(
    result.text,
    /FINORA/i
  );
});