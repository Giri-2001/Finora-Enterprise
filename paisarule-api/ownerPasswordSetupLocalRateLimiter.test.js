"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  WINDOW_MS,
  MAX_ATTEMPTS,
  createOwnerPasswordSetupLocalRateLimiter
} = require("./ownerPasswordSetupLocalRateLimiter");

function request(ip) {
  return {
    socket: {
      remoteAddress: ip
    },
    headers: {
      "x-forwarded-for": "127.0.0.1"
    }
  };
}

test("01 five attempts permitted", async () => {
  const limit =
    createOwnerPasswordSetupLocalRateLimiter({
      now: () => 1000
    });

  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    assert.equal(
      await limit(request("127.0.0.1")),
      true
    );
  }
});

test("02 sixth attempt rejected", async () => {
  const limit =
    createOwnerPasswordSetupLocalRateLimiter({
      now: () => 1000
    });

  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    await limit(request("127.0.0.1"));
  }

  assert.equal(
    await limit(request("127.0.0.1")),
    false
  );
});

test("03 IPv4 and IPv6 share budget", async () => {
  const limit =
    createOwnerPasswordSetupLocalRateLimiter({
      now: () => 1000
    });

  const peers = [
    "127.0.0.1",
    "::1",
    "::ffff:127.0.0.1",
    "127.0.0.1",
    "::1"
  ];

  for (const peer of peers) {
    assert.equal(await limit(request(peer)), true);
  }

  assert.equal(
    await limit(request("::ffff:127.0.0.1")),
    false
  );
});

test("04 remote peer rejected", async () => {
  const limit =
    createOwnerPasswordSetupLocalRateLimiter({
      now: () => 1000
    });

  assert.equal(
    await limit(request("192.168.1.10")),
    false
  );

  assert.equal(
    await limit(request("8.8.8.8")),
    false
  );
});

test("05 spoofed forwarding header ignored", async () => {
  const limit =
    createOwnerPasswordSetupLocalRateLimiter({
      now: () => 1000
    });

  assert.equal(
    await limit(request("10.10.10.10")),
    false
  );
});

test("06 allowance resets after 15 minutes", async () => {
  let clock = 1000;

  const limit =
    createOwnerPasswordSetupLocalRateLimiter({
      now: () => clock
    });

  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    await limit(request("127.0.0.1"));
  }

  clock += WINDOW_MS - 1;

  assert.equal(
    await limit(request("127.0.0.1")),
    false
  );

  clock += 1;

  assert.equal(
    await limit(request("127.0.0.1")),
    true
  );
});

test("07 backward clock fails closed", async () => {
  let clock = 1000;

  const limit =
    createOwnerPasswordSetupLocalRateLimiter({
      now: () => clock
    });

  assert.equal(
    await limit(request("127.0.0.1")),
    true
  );

  clock = 999;

  assert.equal(
    await limit(request("127.0.0.1")),
    false
  );
});

test("08 invalid request denied", async () => {
  const limit =
    createOwnerPasswordSetupLocalRateLimiter({
      now: () => 1000
    });

  assert.equal(await limit(null), false);
  assert.equal(await limit({}), false);
});

test("09 invalid clock denied", async () => {
  const limit =
    createOwnerPasswordSetupLocalRateLimiter({
      now: () => NaN
    });

  assert.equal(
    await limit(request("127.0.0.1")),
    false
  );
});

test("10 configured limits verified", () => {
  assert.equal(MAX_ATTEMPTS, 5);
  assert.equal(WINDOW_MS, 900000);
});

test("11 distinct limiter instances isolated", async () => {
  const first =
    createOwnerPasswordSetupLocalRateLimiter({
      now: () => 1000
    });

  const second =
    createOwnerPasswordSetupLocalRateLimiter({
      now: () => 1000
    });

  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    await first(request("127.0.0.1"));
  }

  assert.equal(
    await first(request("127.0.0.1")),
    false
  );

  assert.equal(
    await second(request("127.0.0.1")),
    true
  );
});