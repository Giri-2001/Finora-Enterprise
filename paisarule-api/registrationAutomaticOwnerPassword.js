"use strict";

const {
  hashOwnerPassword
} = require("./ownerPasswordSecurity");

async function prepareAutomaticOwnerPassword({
  password,
  confirmPassword
} = {}) {

  if (
    typeof password !== "string" ||
    typeof confirmPassword !== "string"
  ) {
    return Object.freeze({
      success: false,
      status: "INVALID_PASSWORD"
    });
  }

  if (password !== confirmPassword) {
    return Object.freeze({
      success: false,
      status: "PASSWORD_MISMATCH"
    });
  }

  // Password policy is enforced by the
  // existing authoritative security module.
  //
  // Never store or return plaintext passwords.
  // The hash is for trusted server-side use only.

  let passwordHash;

  try {
    passwordHash = await hashOwnerPassword(password);
  } catch {
    return Object.freeze({
      success: false,
      status: "INVALID_PASSWORD"
    });
  }

  return Object.freeze({
    success: true,
    status: "PASSWORD_PREPARED",
    passwordHash
  });
}

module.exports = Object.freeze({
  prepareAutomaticOwnerPassword
});