"use strict";

const DEFAULT_WINDOW_MS = 60000;
const DEFAULT_PER_PEER_LIMIT = 20;
const DEFAULT_GLOBAL_LIMIT = 300;
const MAX_TRACKED_PEERS = 4096;

function createUsernameRateLimiter(options = {}) {
  const clock = options.now || Date.now;

  if (typeof clock !== "function") {
    throw new TypeError("INVALID_RATE_LIMIT_CLOCK");
  }

  const perPeerLimit = DEFAULT_PER_PEER_LIMIT;
  const globalLimit = DEFAULT_GLOBAL_LIMIT;
  const windowMs = DEFAULT_WINDOW_MS;

  const peers = new Map();
  let globalCount = 0;
  let globalReset = 0;

  function reject(retryAfterSeconds = 60) {
    return Object.freeze({
      allowed: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil(retryAfterSeconds)
      )
    });
  }

  function check(req) {
    const timestamp = clock();

    if (
      !Number.isFinite(timestamp) ||
      timestamp < 0
    ) {
      return reject();
    }

    // Never trust user-provided proxy headers here.
    // Only the actual TCP socket peer is used.
    const peer = req &&
      req.socket &&
      req.socket.remoteAddress;

    if (
      typeof peer !== "string" ||
      peer.length === 0 ||
      peer.length > 128
    ) {
      return reject();
    }

    if (timestamp >= globalReset) {
      globalCount = 0;
      globalReset = timestamp + windowMs;
    }

    if (globalCount >= globalLimit) {
      return reject(
        (globalReset - timestamp) / 1000
      );
    }

    let entry = peers.get(peer);

    if (!entry || timestamp >= entry.resetAt) {
      if (!entry && peers.size >= MAX_TRACKED_PEERS) {
        for (const [key, value] of peers) {
          if (timestamp >= value.resetAt) {
            peers.delete(key);
          }
        }

        if (peers.size >= MAX_TRACKED_PEERS) {
          return reject();
        }
      }

      entry = {
        count: 0,
        resetAt: timestamp + windowMs
      };

      peers.set(peer, entry);
    }

    if (entry.count >= perPeerLimit) {
      return reject(
        (entry.resetAt - timestamp) / 1000
      );
    }

    entry.count += 1;
    globalCount += 1;

    return Object.freeze({
      allowed: true,
      retryAfterSeconds: 0
    });
  }

  return Object.freeze({ check });
}

function sendUsernameRateLimit(res, result) {
  const retryAfter = (
    result &&
    Number.isInteger(result.retryAfterSeconds) &&
    result.retryAfterSeconds > 0
  )
    ? result.retryAfterSeconds
    : 60;

  const body = JSON.stringify({
    success: false,
    verified: false,
    available: false,
    error: "RATE_LIMITED"
  });

  res.writeHead(429, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Retry-After": String(retryAfter)
  });

  res.end(body);
}

module.exports = {
  createUsernameRateLimiter,
  sendUsernameRateLimit
};