"use strict";

// PAISARULE USERNAME AVAILABILITY FOUNDATION
//
// No database connection or HTTP route is created here.
// The repository callback must be implemented using a
// trusted PostgreSQL connection.
//
// Availability is informational. Final registration
// MUST enforce a database UNIQUE constraint and handle
// simultaneous registrations atomically.

const USERNAME_FORMAT = /^[a-z][a-z0-9._]{3,23}$/;

const RESERVED = new Set([
  "admin",
  "administrator",
  "root",
  "support",
  "system",
  "paisarule",
  "paisaruleadmin",
  "paisarulesupport",
  "security",
  "billing",
  "helpdesk",
  "developer",
  "developers",
  "api",
  "www"
]);

function normalizeUsername(value) {
  if (typeof value !== "string") {
    return null;
  }

  return value.trim().toLowerCase();
}

function validateUsername(value) {
  const username = normalizeUsername(value);

  if (
    username === null ||
    !USERNAME_FORMAT.test(username)
  ) {
    return Object.freeze({
      valid: false,
      username: null,
      reason: "INVALID_USERNAME_FORMAT"
    });
  }

  if (RESERVED.has(username)) {
    return Object.freeze({
      valid: false,
      username: null,
      reason: "RESERVED_USERNAME"
    });
  }

  return Object.freeze({
    valid: true,
    username,
    reason: null
  });
}

function createUsernameAvailabilityService(options) {
  if (
    !options ||
    typeof options.existsByUsername !== "function"
  ) {
    throw new TypeError(
      "TRUSTED_USERNAME_REPOSITORY_REQUIRED"
    );
  }

  const existsByUsername = options.existsByUsername;

  async function checkAvailability(input) {
    const checked = validateUsername(input);

    if (!checked.valid) {
      return Object.freeze({
        available: false,
        username: checked.username,
        reason: checked.reason
      });
    }

    let exists;

    try {
      exists = await existsByUsername(checked.username);
    } catch (_) {
      // Do not leak database errors, SQL, connection
      // information or registered account details.
      return Object.freeze({
        available: false,
        username: checked.username,
        reason: "AVAILABILITY_CHECK_UNAVAILABLE"
      });
    }

    // Only an explicit boolean is accepted.
    // Undefined or malformed repository responses
    // must fail closed.
    if (typeof exists !== "boolean") {
      return Object.freeze({
        available: false,
        username: checked.username,
        reason: "AVAILABILITY_CHECK_UNAVAILABLE"
      });
    }

    return Object.freeze({
      available: !exists,
      username: checked.username,
      reason: exists ? "USERNAME_UNAVAILABLE" : null
    });
  }

  return Object.freeze({
    checkAvailability
  });
}

// This SQL is a repository contract for a FUTURE
// username-reservation table, not an executable
// migration or deployed query.
//
// A separate PostgreSQL UNIQUE(username) constraint
// is required for atomic final registration.

const USERNAME_LOOKUP_SQL = [
  "SELECT EXISTS (",
  "  SELECT 1",
  "  FROM paisarule_owner_username_reservations",
  "  WHERE username = $1",
  ") AS username_exists"
].join("\n");

module.exports = {
  normalizeUsername,
  validateUsername,
  createUsernameAvailabilityService,
  USERNAME_LOOKUP_SQL
};