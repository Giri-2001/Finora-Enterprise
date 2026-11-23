"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createUsernameRateLimiter,
  sendUsernameRateLimit
} = require("./registrationUsernameRateLimiter");

function request(peer, forwarded) {
  return {
    socket: { remoteAddress: peer },
    headers: { "x-forwarded-for": forwarded }
  };
}

test("01 allows first request", () => {
  const limiter = createUsernameRateLimiter({
    now: () => 1000
  });

  assert.equal(
    limiter.check(request("127.0.0.1")).allowed,
    true
  );
});

test("02 limits client after twenty requests", () => {
  const limiter = createUsernameRateLimiter({
    now: () => 1000
  });

  for (let i = 0; i < 20; i++) {
    assert.equal(
      limiter.check(request("127.0.0.1")).allowed,
      true
    );
  }

  const blocked = limiter.check(request("127.0.0.1"));

  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 60);
});

test("03 resets after sixty seconds", () => {
  let now = 1000;
  const limiter = createUsernameRateLimiter({
    now: () => now
  });

  for (let i = 0; i < 20; i++) {
    limiter.check(request("127.0.0.1"));
  }

  assert.equal(
    limiter.check(request("127.0.0.1")).allowed,
    false
  );

  now = 61000;

  assert.equal(
    limiter.check(request("127.0.0.1")).allowed,
    true
  );
});

test("04 different peers have independent quotas", () => {
  const limiter = createUsernameRateLimiter({
    now: () => 1000
  });

  for (let i = 0; i < 20; i++) {
    limiter.check(request("192.0.2.1"));
  }

  assert.equal(
    limiter.check(request("192.0.2.1")).allowed,
    false
  );

  assert.equal(
    limiter.check(request("192.0.2.2")).allowed,
    true
  );
});

test("05 ignores untrusted forwarded IP", () => {
  const limiter = createUsernameRateLimiter({
    now: () => 1000
  });

  for (let i = 0; i < 20; i++) {
    limiter.check(
      request("192.0.2.1", "192.0.2.2")
    );
  }

  assert.equal(
    limiter.check(
      request("192.0.2.1", "192.0.2.99")
    ).allowed,
    false
  );
});

test("06 missing socket peer fails closed", () => {
  const limiter = createUsernameRateLimiter();

  assert.equal(limiter.check({}).allowed, false);
  assert.equal(limiter.check(null).allowed, false);
});

test("07 rejects invalid clock values", () => {
  const limiter = createUsernameRateLimiter({
    now: () => Number.NaN
  });

  assert.equal(
    limiter.check(request("127.0.0.1")).allowed,
    false
  );
});

test("08 global limit blocks other peers", () => {
  const limiter = createUsernameRateLimiter({
    now: () => 1000
  });

  for (let i = 0; i < 300; i++) {
    const peer = "192.0.2." + (Math.floor(i / 20) + 1);
    assert.equal(
      limiter.check(request(peer)).allowed,
      true
    );
  }

  assert.equal(
    limiter.check(request("198.51.100.1")).allowed,
    false
  );
});

test("09 429 response fails closed", () => {
  let status;
  let headers;
  let body;

  const res = {
    writeHead(code, values) {
      status = code;
      headers = values;
    },
    end(value) {
      body = JSON.parse(value);
    }
  };

  sendUsernameRateLimit(res, {
    allowed: false,
    retryAfterSeconds: 27
  });

  assert.equal(status, 429);
  assert.equal(headers["Cache-Control"], "no-store");
  assert.equal(headers["Retry-After"], "27");
  assert.equal(body.success, false);
  assert.equal(body.verified, false);
  assert.equal(body.available, false);
  assert.equal(body.error, "RATE_LIMITED");
});

test("10 limiter does not require DB access", () => {
  const limiter = createUsernameRateLimiter();
  assert.equal(typeof limiter.check, "function");
});

test("11 rejects invalid clock configuration", () => {
  assert.throws(
    () => createUsernameRateLimiter({ now: 1 }),
    /INVALID_RATE_LIMIT_CLOCK/
  );
});