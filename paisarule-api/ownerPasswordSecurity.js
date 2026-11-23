"use strict";

// PAISARULE J5-F2-R8-A
// Pure password hashing and verification.
// No database writes, email delivery or login sessions.
// Intended for the future isolated activation repository.

const crypto = require("node:crypto");
const { promisify } = require("node:util");

const scrypt = promisify(crypto.scrypt);

const COST = 16384;
const BLOCK_SIZE = 8;
const PARALLEL = 1;
const SALT_BYTES = 16;
const KEY_BYTES = 64;
const MAX_MEMORY = 64 * 1024 * 1024;

function validPassword(password) {
  return (
    typeof password === "string" &&
    password.length >= 12 &&
    password.length <= 128 &&
    Buffer.byteLength(password, "utf8") <= 256 &&
    !/[\u0000-\u001f\u007f]/.test(password)
  );
}

async function hashOwnerPassword(password) {
  if (!validPassword(password)) {
    throw new Error("INVALID_OWNER_PASSWORD");
  }

  const salt = crypto.randomBytes(SALT_BYTES);

  const derived = await scrypt(
    password,
    salt,
    KEY_BYTES,
    {
      N: COST,
      r: BLOCK_SIZE,
      p: PARALLEL,
      maxmem: MAX_MEMORY
    }
  );

  const value = [
    "scrypt",
    "v1",
    String(COST),
    String(BLOCK_SIZE),
    String(PARALLEL),
    salt.toString("base64url"),
    derived.toString("base64url")
  ].join("$");

  return value;
}

async function verifyOwnerPassword(password, storedHash) {
  if (
    !validPassword(password) ||
    typeof storedHash !== "string" ||
    storedHash.length > 512
  ) {
    return false;
  }

  const fields = storedHash.split("$");

  if (
    fields.length !== 7 ||
    fields[0] !== "scrypt" ||
    fields[1] !== "v1" ||
    fields[2] !== String(COST) ||
    fields[3] !== String(BLOCK_SIZE) ||
    fields[4] !== String(PARALLEL) ||
    !/^[A-Za-z0-9_-]{22}$/.test(fields[5]) ||
    !/^[A-Za-z0-9_-]{86}$/.test(fields[6])
  ) {
    return false;
  }

  const salt = Buffer.from(fields[5], "base64url");
  const expected = Buffer.from(fields[6], "base64url");

  if (
    salt.length !== SALT_BYTES ||
    expected.length !== KEY_BYTES ||
    salt.toString("base64url") !== fields[5] ||
    expected.toString("base64url") !== fields[6]
  ) {
    return false;
  }

  try {
    const actual = await scrypt(
      password,
      salt,
      KEY_BYTES,
      {
        N: COST,
        r: BLOCK_SIZE,
        p: PARALLEL,
        maxmem: MAX_MEMORY
      }
    );

    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

module.exports = Object.freeze({
  hashOwnerPassword,
  verifyOwnerPassword
});