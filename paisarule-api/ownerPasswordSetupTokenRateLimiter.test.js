"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  WINDOW_MS,
  MAX_ATTEMPTS,
  MAX_TRACKED_TOKENS,
  createOwnerPasswordSetupTokenRateLimiter
} = require("./ownerPasswordSetupTokenRateLimiter");

const TOKEN_A = "A".repeat(43);
const TOKEN_B = "B".repeat(43);

function limiter(now = () => 1000) {
  return createOwnerPasswordSetupTokenRateLimiter({
    now
  });
}

test("01 five attempts permitted", () => {
  const allow = limiter();

  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    assert.equal(allow(TOKEN_A), true);
  }
});

test("02 sixth attempt rejected", () => {
  const allow = limiter();

  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    allow(TOKEN_A);
  }

  assert.equal(allow(TOKEN_A), false);
});

test("03 different tokens have independent limits", () => {
  const allow = limiter();

  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    allow(TOKEN_A);
  }

  assert.equal(allow(TOKEN_A), false);
  assert.equal(allow(TOKEN_B), true);
});

test("04 invalid token formats denied", () => {
  const allow = limiter();

  for (const token of [
    "",
    "invalid",
    "A".repeat(42),
    "A".repeat(44),
    "A".repeat(42) + "=",
    null,
    undefined,
    123
  ]) {
    assert.equal(allow(token), false);
  }
});

test("05 attempt window resets after 15 minutes", () => {
  let clock = 1000;
  const allow = limiter(() => clock);

  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    allow(TOKEN_A);
  }

  clock += WINDOW_MS - 1;

  assert.equal(allow(TOKEN_A), false);

  clock += 1;

  assert.equal(allow(TOKEN_A), true);
});

test("06 clock rollback fails closed", () => {
  let clock = 1000;
  const allow = limiter(() => clock);

  assert.equal(allow(TOKEN_A), true);

  clock = 999;

  assert.equal(allow(TOKEN_A), false);
});

test("07 invalid clock fails closed", () => {
  const allow = limiter(() => NaN);

  assert.equal(allow(TOKEN_A), false);
});

test("08 clock exception fails closed", () => {
  const allow = limiter(() => {
    throw new Error("CLOCK_FAILURE");
  });

  assert.equal(allow(TOKEN_A), false);
});

test("09 max tracked tokens is bounded", () => {
  const allow = limiter();

  for (let i = 0; i < MAX_TRACKED_TOKENS; i++) {
    const token = i
      .toString(36)
      .padStart(43, "A");

    assert.equal(allow(token), true);
  }

  assert.equal(allow("Z".repeat(43)), false);
});

test("10 expired entries can be reclaimed", () => {
  let clock = 1000;
  const allow = limiter(() => clock);

  for (let i = 0; i < MAX_TRACKED_TOKENS; i++) {
    const token = i
      .toString(36)
      .padStart(43, "A");

    assert.equal(allow(token), true);
  }

  clock += WINDOW_MS;

  assert.equal(allow("Z".repeat(43)), true);
});

test("11 limits are fixed", () => {
  assert.equal(MAX_ATTEMPTS, 5);
  assert.equal(WINDOW_MS, 900000);
  assert.equal(MAX_TRACKED_TOKENS, 256);
});

test("12 raw token is not used as Map key", () => {
  const source = fs.readFileSync(
    path.join(
      __dirname,
      "ownerPasswordSetupTokenRateLimiter.js"
    ),
    "utf8"
  );

  assert.match(source, /createHmac\("sha256", key\)/);
  assert.match(source, /attempts\.get\(fingerprint\)/);
  assert.match(source, /attempts\.set\(fingerprint/);
  assert.doesNotMatch(source, /attempts\.set\(token/);
});