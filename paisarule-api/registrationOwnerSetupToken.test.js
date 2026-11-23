"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createOwnerSetupToken,
  hashOwnerSetupToken,
  verifyOwnerSetupToken,
  buildOwnerSetupUrl,
  DEFAULT_TTL_MS
} = require("./registrationOwnerSetupToken");

const NOW = Date.parse("2026-11-20T12:00:00.000Z");

test("01 generate 256-bit token", () => {
  const result = createOwnerSetupToken({ now: NOW });

  assert.match(result.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(
    Buffer.from(result.token, "base64url").length,
    32
  );
});

test("02 generate different tokens", () => {
  const a = createOwnerSetupToken({ now: NOW });
  const b = createOwnerSetupToken({ now: NOW });

  assert.notEqual(a.token, b.token);
  assert.notEqual(a.tokenHash, b.tokenHash);
});

test("03 store hash instead of raw token", () => {
  const item = createOwnerSetupToken({ now: NOW });

  assert.match(item.tokenHash, /^[0-9a-f]{64}$/);
  assert.notEqual(item.token, item.tokenHash);
  assert.equal(
    hashOwnerSetupToken(item.token),
    item.tokenHash
  );
});

test("04 correct token before expiry accepted", () => {
  const item = createOwnerSetupToken({ now: NOW });

  assert.equal(
    verifyOwnerSetupToken({
      token: item.token,
      storedTokenHash: item.tokenHash,
      expiresAt: item.expiresAt,
      now: NOW + 1000
    }),
    true
  );
});

test("05 wrong token denied", () => {
  const a = createOwnerSetupToken({ now: NOW });
  const b = createOwnerSetupToken({ now: NOW });

  assert.equal(
    verifyOwnerSetupToken({
      token: b.token,
      storedTokenHash: a.tokenHash,
      expiresAt: a.expiresAt,
      now: NOW
    }),
    false
  );
});

test("06 expired token denied", () => {
  const item = createOwnerSetupToken({ now: NOW });

  assert.equal(
    verifyOwnerSetupToken({
      token: item.token,
      storedTokenHash: item.tokenHash,
      expiresAt: item.expiresAt,
      now: NOW + DEFAULT_TTL_MS
    }),
    false
  );
});

test("07 malformed token denied", () => {
  const item = createOwnerSetupToken({ now: NOW });

  assert.equal(
    verifyOwnerSetupToken({
      token: "short",
      storedTokenHash: item.tokenHash,
      expiresAt: item.expiresAt,
      now: NOW
    }),
    false
  );
});

test("08 invalid stored hash denied", () => {
  const item = createOwnerSetupToken({ now: NOW });

  assert.equal(
    verifyOwnerSetupToken({
      token: item.token,
      storedTokenHash: "bad-hash",
      expiresAt: item.expiresAt,
      now: NOW
    }),
    false
  );
});

test("09 secure URL matches Welcome Email contract", () => {
  const item = createOwnerSetupToken({ now: NOW });
  const url = new URL(buildOwnerSetupUrl(item.token));

  assert.equal(url.protocol, "https:");
  assert.equal(url.hostname, "paisarule.com");
  assert.equal(url.pathname, "/setup-password");
  assert.equal(url.searchParams.get("token"), item.token);
});

test("10 invalid generation time denied", () => {
  assert.throws(
    () => createOwnerSetupToken({ now: -1 }),
    /INVALID_SETUP_TIME/
  );
});

test("11 exact expiry is 24 hours", () => {
  const item = createOwnerSetupToken({ now: NOW });

  assert.equal(
    Date.parse(item.expiresAt) - NOW,
    DEFAULT_TTL_MS
  );
});

test("12 welcome email integration composition", () => {
  const {
    createOwnerWelcomeEmail
  } = require("./registrationOwnerWelcomeEmail");

  const item = createOwnerSetupToken({ now: NOW });

  const mail = createOwnerWelcomeEmail({
    approvalStatus: "APPROVED",
    businessName: "Test Business 1",
    branchName: "Test Branch 1",
    username: "testowner",
    setupUrl: buildOwnerSetupUrl(item.token)
  });

  assert.match(mail.text, /Congratulations/);
  assert.match(mail.text, /Test Business 1/);
  assert.match(mail.text, /setup-password/);
  assert.equal(
    mail.text.includes(item.tokenHash),
    false
  );
});