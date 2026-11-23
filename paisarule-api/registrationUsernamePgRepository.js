"use strict";

const {
  USERNAME_LOOKUP_SQL,
  validateUsername
} = require("./registrationUsernameAvailability");

// Read-only PostgreSQL repository contract.
//
// A real pg.Pool must be injected by the trusted API.
// No global connection or DATABASE_URL access here.
//
// Future integration must use the approved database
// role with SELECT-only privileges for this table.

function createUsernamePgRepository(options) {
  if (
    !options ||
    !options.pool ||
    typeof options.pool.query !== "function"
  ) {
    throw new TypeError("TRUSTED_PG_POOL_REQUIRED");
  }

  const pool = options.pool;

  async function existsByUsername(username) {
    const validated = validateUsername(username);

    if (
      !validated.valid ||
      validated.username !== username
    ) {
      throw new TypeError("INVALID_REPOSITORY_USERNAME");
    }

    // Parameterized query. No dynamic table names,
    // string interpolation, or user-provided SQL.
    const result = await pool.query({
      text: USERNAME_LOOKUP_SQL,
      values: [username],
      rowMode: "array"
    });

    // pg SELECT EXISTS should return precisely
    // one row with one boolean value.
    //
    // Reject unexpected shapes instead of
    // accidentally treating them as "not found".
    if (
      !result ||
      !Array.isArray(result.rows) ||
      result.rows.length !== 1 ||
      !Array.isArray(result.rows[0]) ||
      result.rows[0].length !== 1 ||
      typeof result.rows[0][0] !== "boolean"
    ) {
      throw new Error("INVALID_PG_USERNAME_RESULT");
    }

    return result.rows[0][0];
  }

  return Object.freeze({
    existsByUsername
  });
}

module.exports = {
  createUsernamePgRepository
};