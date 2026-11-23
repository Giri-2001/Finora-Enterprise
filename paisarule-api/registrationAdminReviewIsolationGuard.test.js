"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  assertIsolatedRegistrationReviewClient
} = require("./registrationAdminReviewIsolationGuard");

const ROOT =
  process.env.LOCALAPPDATA ||
  "C:\\Users\\hp\\AppData\\Local";

const TEST_DIRECTORY = path.win32.join(
  ROOT,
  "PAISARULE-PG17-ISOLATED-TEST",
  "data"
);

function identity(overrides = {}) {
  return {
    database_name: "paisarule_registration_schema_test",
    database_role: "paisarule_schema_admin",
    server_address: "127.0.0.1",
    server_port: 55438,
    data_directory: TEST_DIRECTORY,
    transaction_read_only: "off",
    ...overrides
  };
}

function fixture(row = identity()) {
  const calls = [];

  return {
    calls,
    client: {
      async query(sql) {
        calls.push(sql);
        return { rows: [row] };
      }
    }
  };
}

const originals = {
  railwayProject: process.env.RAILWAY_PROJECT_ID,
  railwayEnvironment: process.env.RAILWAY_ENVIRONMENT_ID,
  railwayService: process.env.RAILWAY_SERVICE_ID,
  ci: process.env.CI,
  localAppData: process.env.LOCALAPPDATA
};

function restoreEnvironment() {
  for (const [name, value] of [
    ["RAILWAY_PROJECT_ID", originals.railwayProject],
    ["RAILWAY_ENVIRONMENT_ID", originals.railwayEnvironment],
    ["RAILWAY_SERVICE_ID", originals.railwayService],
    ["CI", originals.ci],
    ["LOCALAPPDATA", originals.localAppData]
  ]) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
}

test.after(restoreEnvironment);

function localTestEnvironment() {
  delete process.env.RAILWAY_PROJECT_ID;
  delete process.env.RAILWAY_ENVIRONMENT_ID;
  delete process.env.RAILWAY_SERVICE_ID;
  delete process.env.CI;
  process.env.LOCALAPPDATA = ROOT;
}

test("01 valid isolated DB connection accepted", async () => {
  localTestEnvironment();
  const f = fixture();

  if (process.platform !== "win32") {
    await assert.rejects(
      assertIsolatedRegistrationReviewClient(f.client),
      /ISOLATED_REVIEW_DATABASE_REQUIRED/
    );
    return;
  }

  const result =
    await assertIsolatedRegistrationReviewClient(f.client);

  assert.equal(result.verified, true);
  assert.equal(result.port, 55438);
  assert.equal(f.calls.length, 1);
  assert.match(f.calls[0], /current_database/);
  assert.match(f.calls[0], /data_directory/);
});

test("02 production database name rejected", async () => {
  localTestEnvironment();
  const f = fixture(identity({
    database_name: "paisarule_production"
  }));

  await assert.rejects(
    assertIsolatedRegistrationReviewClient(f.client),
    /ISOLATED_REVIEW_DATABASE_REQUIRED/
  );
});

test("03 unexpected database role rejected", async () => {
  localTestEnvironment();
  const f = fixture(identity({
    database_role: "production_admin"
  }));

  await assert.rejects(
    assertIsolatedRegistrationReviewClient(f.client),
    /ISOLATED_REVIEW_DATABASE_REQUIRED/
  );
});

test("04 incorrect PostgreSQL port rejected", async () => {
  localTestEnvironment();
  const f = fixture(identity({
    server_port: 5432
  }));

  await assert.rejects(
    assertIsolatedRegistrationReviewClient(f.client),
    /ISOLATED_REVIEW_DATABASE_REQUIRED/
  );
});

test("05 remote database address rejected", async () => {
  localTestEnvironment();
  const f = fixture(identity({
    server_address: "10.10.10.10"
  }));

  await assert.rejects(
    assertIsolatedRegistrationReviewClient(f.client),
    /ISOLATED_REVIEW_DATABASE_REQUIRED/
  );
});

test("06 external data directory rejected", async () => {
  localTestEnvironment();
  const f = fixture(identity({
    data_directory: "C:\\Production\\Postgres\\data"
  }));

  await assert.rejects(
    assertIsolatedRegistrationReviewClient(f.client),
    /ISOLATED_REVIEW_DATABASE_REQUIRED/
  );
});

test("07 read-only transaction rejected for writes", async () => {
  localTestEnvironment();
  const f = fixture(identity({
    transaction_read_only: "on"
  }));

  await assert.rejects(
    assertIsolatedRegistrationReviewClient(f.client),
    /ISOLATED_REVIEW_DATABASE_REQUIRED/
  );
});

test("08 Railway environment fails closed", async () => {
  localTestEnvironment();
  process.env.RAILWAY_PROJECT_ID = "test-project";

  const f = fixture();

  await assert.rejects(
    assertIsolatedRegistrationReviewClient(f.client),
    /ISOLATED_REVIEW_DATABASE_REQUIRED/
  );

  assert.equal(f.calls.length, 0);
  delete process.env.RAILWAY_PROJECT_ID;
});

test("09 database identity query failure denied", async () => {
  localTestEnvironment();

  const client = {
    async query() {
      throw new Error("SENSITIVE_DATABASE_FAILURE");
    }
  };

  await assert.rejects(
    assertIsolatedRegistrationReviewClient(client),
    (error) =>
      error.message === "ISOLATED_REVIEW_DATABASE_REQUIRED"
  );
});

test("10 invalid and missing client rejected", async () => {
  localTestEnvironment();

  await assert.rejects(
    assertIsolatedRegistrationReviewClient(null),
    /ISOLATED_REVIEW_DATABASE_REQUIRED/
  );

  const f = fixture(null);

  await assert.rejects(
    assertIsolatedRegistrationReviewClient(f.client),
    /ISOLATED_REVIEW_DATABASE_REQUIRED/
  );
});

test("11 directory traversal outside test root denied", async () => {
  localTestEnvironment();

  const f = fixture(identity({
    data_directory: path.win32.join(
      ROOT,
      "PAISARULE-PG17-ISOLATED-TEST",
      "..",
      "production-data"
    )
  }));

  await assert.rejects(
    assertIsolatedRegistrationReviewClient(f.client),
    /ISOLATED_REVIEW_DATABASE_REQUIRED/
  );
});

test("12 missing data directory denied", async () => {
  localTestEnvironment();

  const f = fixture(identity({
    data_directory: null
  }));

  await assert.rejects(
    assertIsolatedRegistrationReviewClient(f.client),
    /ISOLATED_REVIEW_DATABASE_REQUIRED/
  );
});