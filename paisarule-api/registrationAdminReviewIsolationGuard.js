"use strict";

// PAISARULE C5-T2-R13-J2
// Isolated registration review database identity guard.
//
// IMPORTANT:
// Call with the SAME PostgreSQL client used for the review
// transaction, after BEGIN and before the first UPDATE.
// This module does not perform writes or activate any route.

const path = require("node:path");

const EXPECTED_DATABASE =
  "paisarule_registration_schema_test";

const EXPECTED_ROLE =
  "paisarule_schema_admin";

const EXPECTED_PORT = 55438;

const LOCAL_ADDRESSES = new Set([
  "127.0.0.1",
  "::1",
  "::ffff:127.0.0.1"
]);

const IDENTITY_SQL = `
SELECT
  current_database() AS database_name,
  current_user AS database_role,
  host(inet_server_addr()) AS server_address,
  inet_server_port() AS server_port,
  current_setting('data_directory') AS data_directory,
  current_setting('transaction_read_only') AS transaction_read_only
`;

function isolationFailure() {
  return new Error("ISOLATED_REVIEW_DATABASE_REQUIRED");
}

function insideExpectedDirectory(actual, root) {
  if (
    typeof actual !== "string" ||
    !actual.trim() ||
    typeof root !== "string" ||
    !root.trim()
  ) {
    return false;
  }

  const target = path.win32.resolve(actual);
  const expectedRoot = path.win32.resolve(root);

  const relative =
    path.win32.relative(expectedRoot, target);

  return (
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(".." + path.win32.sep) &&
    !path.win32.isAbsolute(relative)
  );
}

async function assertIsolatedRegistrationReviewClient(client) {
  // This guard is intentionally limited to local Windows tests.
  // Railway, Linux production, and macOS cannot activate it.
  if (
    process.platform !== "win32" ||
    process.env.RAILWAY_PROJECT_ID ||
    process.env.RAILWAY_ENVIRONMENT_ID ||
    process.env.RAILWAY_SERVICE_ID ||
    process.env.CI === "true"
  ) {
    throw isolationFailure();
  }

  const localAppData = process.env.LOCALAPPDATA;

  if (
    typeof localAppData !== "string" ||
    !path.win32.isAbsolute(localAppData)
  ) {
    throw isolationFailure();
  }

  if (!client || typeof client.query !== "function") {
    throw isolationFailure();
  }

  const expectedDataRoot = path.win32.join(
    localAppData,
    "PAISARULE-PG17-ISOLATED-TEST"
  );

  let result;

  try {
    // Read identity on the exact connection used for review.
    result = await client.query(IDENTITY_SQL);
  } catch {
    // Fail closed even if data_directory is not readable.
    throw isolationFailure();
  }

  if (
    !result ||
    !Array.isArray(result.rows) ||
    result.rows.length !== 1
  ) {
    throw isolationFailure();
  }

  const row = result.rows[0];

  if (
    !row ||
    row.database_name !== EXPECTED_DATABASE ||
    row.database_role !== EXPECTED_ROLE ||
    !LOCAL_ADDRESSES.has(row.server_address) ||
    Number(row.server_port) !== EXPECTED_PORT ||
    row.transaction_read_only !== "off" ||
    !insideExpectedDirectory(
      row.data_directory,
      expectedDataRoot
    )
  ) {
    throw isolationFailure();
  }

  return Object.freeze({
    verified: true,
    database: EXPECTED_DATABASE,
    port: EXPECTED_PORT
  });
}

module.exports = {
  assertIsolatedRegistrationReviewClient
};