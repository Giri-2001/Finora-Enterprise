"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const ROOT = __dirname;
const MANIFEST = "registrationMigrationManifestD518.json";

const EXPECTED_DATABASE =
  "paisarule_d518_migration_disposable";

const EXPECTED_FILES = [
  "registrationIsolatedMigrationBundle.sql",
  "registrationApplicationProfilesMigrationD518.sql",
  "registrationUsernameReservationSchemaDraft.sql",
  "registrationBusinessBranchMigrationD518.sql"
];

function fail(code) {
  throw new Error(code);
}

function hashFile(file) {
  return crypto
    .createHash("sha256")
    .update(fs.readFileSync(file))
    .digest("hex")
    .toUpperCase();
}

function runPreflight() {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, MANIFEST), "utf8")
  );

  if (
    manifest.project !== "PAISARULE" ||
    manifest.feature !== "D518 Registration" ||
    manifest.targetDatabase !== EXPECTED_DATABASE
  ) {
    fail("MANIFEST_IDENTITY_MISMATCH");
  }

  if (
    manifest.executionApproved !== false ||
    manifest.productionAllowed !== false ||
    manifest.databaseConnectionsAllowed !== false
  ) {
    fail("RELEASE_HOLD_INVALID");
  }

  if (
    manifest.migrationCount !== 4 ||
    !Array.isArray(manifest.migrations) ||
    manifest.migrations.length !== 4
  ) {
    fail("MIGRATION_COUNT_INVALID");
  }

  for (let i = 0; i < EXPECTED_FILES.length; i++) {
    const entry = manifest.migrations[i];

    if (
      entry.order !== i + 1 ||
      entry.file !== EXPECTED_FILES[i] ||
      entry.executionApproved !== false
    ) {
      fail("MIGRATION_ORDER_INVALID");
    }

    const filePath = path.resolve(ROOT, entry.file);

    if (path.dirname(filePath) !== ROOT) {
      fail("MIGRATION_PATH_ESCAPE");
    }

    if (hashFile(filePath) !== entry.sha256.toUpperCase()) {
      fail("MIGRATION_HASH_MISMATCH");
    }

    console.log("PASS: MIGRATION_" + entry.order);
  }

  const draft = fs.readFileSync(
    path.join(ROOT, EXPECTED_FILES[2]),
    "utf8"
  );

  if (!/DO NOT EXECUTE ON TEST POSTGRESQL YET/i.test(draft)) {
    fail("USERNAME_EXECUTION_HOLD_MISSING");
  }

  console.log("PASS: USERNAME_EXECUTION_HOLD");
  console.log("PASS: NO_DATABASE_CONNECTION");
  console.log("D518_R53_PREFLIGHT=PASS");
}

if (process.argv[2] !== "--preflight") {
  console.log("EXECUTION_DISABLED_R53");
  process.exitCode = 2;
} else {
  try {
    runPreflight();
  } catch (error) {
    console.log("FAIL: " + error.message);
    process.exitCode = 1;
  }
}
