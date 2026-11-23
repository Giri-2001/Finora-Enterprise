"use strict";

// PAISARULE J5-F2-R4
// Pure token generation and verification.
// No DB writes, email sends or HTTP endpoints.
// Single-use is NOT enforced here: a future
// transactional database service must enforce it.

const crypto = require("node:crypto");

const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const HASH_PATTERN = /^[0-9a-f]{64}$/;
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

function hashOwnerSetupToken(token) {
  if (
    typeof token !== "string" ||
    !TOKEN_PATTERN.test(token)
  ) {
    throw new Error("INVALID_SETUP_TOKEN");
  }

  return crypto
    .createHash("sha256")
    .update("PAISARULE_OWNER_PASSWORD_SETUP_V1:")
    .update(token, "ascii")
    .digest("hex");
}

function createOwnerSetupToken({
  now = Date.now()
} = {}) {
  if (!Number.isSafeInteger(now) || now < 0) {
    throw new Error("INVALID_SETUP_TIME");
  }

  if (
    now > Number.MAX_SAFE_INTEGER - DEFAULT_TTL_MS
  ) {
    throw new Error("INVALID_SETUP_TIME");
  }

  const token = crypto
    .randomBytes(TOKEN_BYTES)
    .toString("base64url");

  const tokenHash = hashOwnerSetupToken(token);
  const expiresAt = new Date(
    now + DEFAULT_TTL_MS
  ).toISOString();

  // Caller may place the raw token only in a
  // secure setup link. Persist tokenHash only.
  return Object.freeze({
    token,
    tokenHash,
    expiresAt
  });
}

function verifyOwnerSetupToken({
  token,
  storedTokenHash,
  expiresAt,
  now = Date.now()
} = {}) {
  if (
    typeof token !== "string" ||
    !TOKEN_PATTERN.test(token) ||
    typeof storedTokenHash !== "string" ||
    !HASH_PATTERN.test(storedTokenHash) ||
    typeof expiresAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(expiresAt) ||
    !Number.isSafeInteger(now) ||
    now < 0
  ) {
    return false;
  }

  const expiry = Date.parse(expiresAt);

  if (
    !Number.isFinite(expiry) ||
    new Date(expiry).toISOString() !== expiresAt ||
    now >= expiry
  ) {
    return false;
  }

  const actual = Buffer.from(
    hashOwnerSetupToken(token),
    "hex"
  );

  const expected = Buffer.from(
    storedTokenHash,
    "hex"
  );

  return crypto.timingSafeEqual(actual, expected);
}

function buildOwnerSetupUrl(token) {
  if (
    typeof token !== "string" ||
    !TOKEN_PATTERN.test(token)
  ) {
    throw new Error("INVALID_SETUP_TOKEN");
  }

  const url = new URL(
    "https://paisarule.com/setup-password"
  );

  url.searchParams.set("token", token);

  return url.toString();
}

module.exports = Object.freeze({
  createOwnerSetupToken,
  hashOwnerSetupToken,
  verifyOwnerSetupToken,
  buildOwnerSetupUrl,
  DEFAULT_TTL_MS
});