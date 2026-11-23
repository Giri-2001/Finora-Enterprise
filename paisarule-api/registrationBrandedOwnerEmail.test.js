"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createBrandedOwnerEmail
} = require("./registrationBrandedOwnerEmail");

const {
  createOwnerSetupToken,
  buildOwnerSetupUrl
} = require("./registrationOwnerSetupToken");

function input(decision) {
  return {
    decision,
    ownerName: "Test Owner",
    businessName: "Test Finance",
    branchName: "Main Branch",
    username: "testowner1"
  };
}

test("D467-01 Approved contains secure setup and contact", () => {
  const data = input("APPROVED");
  data.setupUrl = buildOwnerSetupUrl(
    createOwnerSetupToken().token
  );

  const mail = createBrandedOwnerEmail(data);

  assert.equal(mail.reply_to, "girish@paisarule.com");
  assert.equal(
    mail.from,
    "PAISARULE <noreply@paisarule.com>"
  );
  assert.match(mail.html, /Create My Password/);
  assert.match(mail.html, /mailto:girish@paisarule.com/);
  assert.match(mail.text, /girish@paisarule.com/);
  assert.match(mail.html, /cid:paisarule-official-brand/);
  assert.equal(mail.attachments.length, 1);
  assert.equal(
    mail.attachments[0].content_id,
    "paisarule-official-brand"
  );
  assert.ok(mail.attachments[0].content.length > 100);
});

test("D467-02 Rejection has no setup link", () => {
  const mail = createBrandedOwnerEmail(input("REJECTED"));

  assert.match(mail.text, /REJECTED/);
  assert.match(mail.html, /girish@paisarule.com/);
  assert.doesNotMatch(mail.html, /Create My Password/);
  assert.doesNotMatch(mail.text, /setup-password/);
});

test("D467-03 Rejected cannot receive setup URL", () => {
  const data = input("REJECTED");
  data.setupUrl = "https://paisarule.com/";

  assert.throws(
    () => createBrandedOwnerEmail(data),
    /REJECTED_SETUP_LINK_FORBIDDEN/
  );
});

test("D467-04 Untrusted HTML is escaped", () => {
  const data = input("REJECTED");
  data.ownerName = "<script>alert(1)</script>";

  const mail = createBrandedOwnerEmail(data);

  assert.doesNotMatch(mail.html, /<script>/);
  assert.match(mail.html, /&lt;script&gt;/);
});

test("D467-05 Cannot email pending applications", () => {
  assert.throws(
    () => createBrandedOwnerEmail(input("PENDING")),
    /INVALID_REGISTRATION_DECISION/
  );
});