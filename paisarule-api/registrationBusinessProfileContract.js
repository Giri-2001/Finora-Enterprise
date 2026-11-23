"use strict";

/*
 * Registration business profile validation only.
 * This module neither writes to PostgreSQL nor
 * grants branch access or approval.
 */

const FIELDS = Object.freeze([
  "businessName",
  "branchArea",
  "ownerName",
  "whatsapp",
  "username"
]);

function reject(field) {
  return Object.freeze({
    ok: false,
    error: "INVALID_BUSINESS_PROFILE",
    field
  });
}

function cleanName(value, maxLength) {
  if (typeof value !== "string") return null;

  const cleaned = value.trim().replace(/\s+/g, " ");

  if (
    cleaned.length < 2 ||
    cleaned.length > maxLength ||
    /[\u0000-\u001f\u007f<>]/.test(cleaned)
  ) {
    return null;
  }

  return cleaned;
}

function validateRegistrationBusinessProfile(input) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    return reject("profile");
  }

  const keys = Object.keys(input);

  if (
    keys.length !== FIELDS.length ||
    keys.some(key => !FIELDS.includes(key))
  ) {
    return reject("fields");
  }

  const businessName = cleanName(input.businessName, 100);
  if (!businessName) return reject("businessName");

  const branchArea = cleanName(input.branchArea, 80);
  if (!branchArea) return reject("branchArea");

  const ownerName = cleanName(input.ownerName, 100);
  if (!ownerName) return reject("ownerName");

  if (
    typeof input.whatsapp !== "string" ||
    !/^[6-9][0-9]{9}$/.test(input.whatsapp)
  ) {
    return reject("whatsapp");
  }

  if (
    typeof input.username !== "string" ||
    !/^[a-z][a-z0-9._]{3,23}$/.test(input.username)
  ) {
    return reject("username");
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      businessName,
      branchArea,
      ownerName,
      whatsapp: input.whatsapp,
      username: input.username
    })
  });
}

module.exports = Object.freeze({
  FIELDS,
  validateRegistrationBusinessProfile
});