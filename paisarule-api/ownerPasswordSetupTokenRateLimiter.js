"use strict";

// PAISARULE J5-F2-R14-E3
//
// Isolated LOCAL password setup token attempt limiter.
// No HTTP listener, database access or email dispatch.
//
// Rate limit: 5 attempts per token per 15-minute window.
// Token values are NEVER stored in the in-memory Map.
// Each token is identified by an HMAC-SHA256 fingerprint.
//
// An ephemeral random key is generated per limiter instance.
// This is NOT a production or distributed rate limiter.
//
// Call allowTokenAttempt AFTER validating the request body,
// but BEFORE attempting database activation.
//
// Invalid or missing token format is rejected.
// All attempts count, including successful attempts.
//
// Local request/IP limiting must also remain in force.

const crypto = require("node:crypto");

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_TRACKED_TOKENS = 256;

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function createOwnerPasswordSetupTokenRateLimiter({
  now = Date.now
} = {}) {
  if (typeof now !== "function") {
    throw new Error("CLOCK_REQUIRED");
  }

  const key = crypto.randomBytes(32);
  const attempts = new Map();
  let previousClock = null;

  return function allowTokenAttempt(token) {
    if (
      typeof token !== "string" ||
      !TOKEN_PATTERN.test(token)
    ) {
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

    // Any backward clock change fails closed.
    if (
      previousClock !== null &&
      current < previousClock
    ) {
      return false;
    }

    previousClock = current;

    const fingerprint = crypto
      .createHmac("sha256", key)
      .update("PAISARULE-OWNER-SETUP-R14-E3:")
      .update(token, "utf8")
      .digest("hex");

    let entry = attempts.get(fingerprint);

    // Reset only this token's expired window.
    if (
      entry &&
      current - entry.start >= WINDOW_MS
    ) {
      attempts.delete(fingerprint);
      entry = undefined;
    }

    if (!entry) {
      // Bounded storage: reject rather than evicting
      // an active token and resetting its attempt budget.
      if (attempts.size >= MAX_TRACKED_TOKENS) {
        // Expired entries can be safely purged.
        for (const [id, item] of attempts) {
          if (current - item.start >= WINDOW_MS) {
            attempts.delete(id);
          }
        }

        if (attempts.size >= MAX_TRACKED_TOKENS) {
          return false;
        }
      }

      attempts.set(fingerprint, {
        start: current,
        count: 1
      });

      return true;
    }

    if (entry.count >= MAX_ATTEMPTS) {
      return false;
    }

    entry.count += 1;
    return true;
  };
}

module.exports = Object.freeze({
  WINDOW_MS,
  MAX_ATTEMPTS,
  MAX_TRACKED_TOKENS,
  createOwnerPasswordSetupTokenRateLimiter
});