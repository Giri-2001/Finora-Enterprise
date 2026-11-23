"use strict";

// PAISARULE J5-F2-R14-E1
// Localhost-only, per-process request rate limiter.
//
// Strictly for the isolated local Password Setup API.
// Counts all attempts, including successful requests.
// Maximum 5 attempts within a 15-minute window.
//
// Does not trust X-Forwarded-For or other client headers.
// All loopback address forms share one bucket.
//
// This is only the pre-body IP/request limiter.
// A separate server-authoritative token/account attempt
// limit is required before live activation.
//
// No DB, HTTP listener, email transport or environment
// variables are accessed by this module.

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

const LOOPBACK = new Set([
  "127.0.0.1",
  "::1",
  "::ffff:127.0.0.1"
]);

function createOwnerPasswordSetupLocalRateLimiter({
  now = Date.now
} = {}) {
  if (typeof now !== "function") {
    throw new Error("CLOCK_REQUIRED");
  }

  let windowStart = null;
  let attempts = 0;

  return async function rateLimit(req) {
    const peer = req &&
      req.socket &&
      req.socket.remoteAddress;

    // This module cannot authorize a public or
    // proxy-forwarded client.
    if (!LOOPBACK.has(peer)) {
      return false;
    }

    let current;

    try {
      current = now();
    } catch {
      return false;
    }

    if (
      !Number.isSafeInteger(current) ||
      current < 0
    ) {
      return false;
    }

    if (windowStart === null) {
      windowStart = current;
      attempts = 0;
    }

    // A backward clock adjustment must not reset
    // the attempt budget.
    if (current < windowStart) {
      return false;
    }

    if (current - windowStart >= WINDOW_MS) {
      windowStart = current;
      attempts = 0;
    }

    if (attempts >= MAX_ATTEMPTS) {
      return false;
    }

    attempts += 1;
    return true;
  };
}

module.exports = Object.freeze({
  WINDOW_MS,
  MAX_ATTEMPTS,
  createOwnerPasswordSetupLocalRateLimiter
});