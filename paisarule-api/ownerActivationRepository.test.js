"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  createOwnerSetupToken
} = require("./registrationOwnerSetupToken");

const source = fs.readFileSync(
  path.join(__dirname, "ownerActivationRepository.js"),
  "utf8"
);

// For tests only, replace the DB identity guard with
// a mock before loading the repository. Restore it
// immediately after module initialization.
// The actual source has no injectable guard override.
const guardPath = require.resolve(
  "./registrationAdminReviewIsolationGuard"
);

const repositoryPath = require.resolve(
  "./ownerActivationRepository"
);

const realGuard = require(guardPath);
const originalExports = require.cache[guardPath].exports;

let guardAllowed = true;
let guardCalls = 0;

require.cache[guardPath].exports = {
  ...realGuard,
  assertIsolatedRegistrationReviewClient:
    async () => {
      guardCalls++;

      if (!guardAllowed) {
        throw new Error("MOCK_ISOLATION_DENIED");
      }
    }
};

let activateApprovedOwner;

try {
  delete require.cache[repositoryPath];

  ({
    activateApprovedOwner
  } = require(repositoryPath));
} finally {
  require.cache[guardPath].exports = originalExports;
}

const ID = "11111111-1111-4111-8111-111111111111";
const PASSWORD = "OwnerTest#Secure2026";

function createMock(options = {}) {
  const calls = [];
  let released = false;
  let committed = false;
  let rolledBack = false;

  const client = {
    async query(sql) {
      const statement = String(sql).trim();
      calls.push(statement);

      if (statement === "BEGIN" ||
          statement === "COMMIT" ||
          statement === "ROLLBACK") {
        if (statement === "COMMIT") committed = true;
        if (statement === "ROLLBACK") rolledBack = true;

        return { rows: [] };
      }

      if (statement.includes("FOR UPDATE OF i, a")) {
        return {
          rows: options.missing
            ? []
            : [{
                registration_intent_id: ID,
                expires_at: new Date(
                  Date.now() + 3600000
                ),
                consumed_at:
                  options.consumed ? new Date() : null,
                revoked_at:
                  options.revoked ? new Date() : null,
                approval_status:
                  options.status || "APPROVED"
              }]
        };
      }

      if (statement.startsWith(
        "INSERT INTO"
      )) {
        return {
          rows: options.insertConflict
            ? []
            : [{ registration_intent_id: ID }]
        };
      }

      if (statement.startsWith(
        "UPDATE public.paisarule_owner_setup_invitations"
      )) {
        return {
          rows: options.expiredAtWrite
            ? []
            : [{ registration_intent_id: ID }]
        };
      }

      throw new Error("UNEXPECTED_MOCK_SQL");
    },

    release() {
      released = true;
    }
  };

  return {
    pool: {
      async connect() {
        return client;
      }
    },
    result() {
      return {
        calls,
        released,
        committed,
        rolledBack
      };
    }
  };
}

async function execute(options = {}) {
  guardAllowed = true;
  guardCalls = 0;

  const mock = createMock(options);
  const token = createOwnerSetupToken().token;

  const result = await activateApprovedOwner({
    pool: mock.pool,
    token,
    password: PASSWORD
  });

  return {
    result,
    ...mock.result()
  };
}

test("01 approved unused token activates owner", async () => {
  const run = await execute();

  assert.equal(run.result.success, true);
  assert.equal(run.result.status, "OWNER_ACTIVATED");
  assert.equal(run.committed, true);
  assert.equal(run.rolledBack, false);
  assert.equal(run.released, true);
  assert.equal(guardCalls, 1);
});

test("02 missing token does not activate", async () => {
  const run = await execute({ missing: true });

  assert.equal(run.result.success, false);
  assert.equal(run.committed, false);
  assert.equal(run.rolledBack, true);
});

test("03 previously consumed token is denied", async () => {
  const run = await execute({ consumed: true });

  assert.equal(run.result.success, false);
  assert.equal(run.committed, false);
});

test("04 revoked token is denied", async () => {
  const run = await execute({ revoked: true });

  assert.equal(run.result.success, false);
  assert.equal(run.committed, false);
});

test("05 pending application is denied", async () => {
  const run = await execute({ status: "PENDING" });

  assert.equal(run.result.success, false);
  assert.equal(run.committed, false);
});

test("06 already activated Owner cannot overwrite", async () => {
  const run = await execute({ insertConflict: true });

  assert.equal(run.result.success, false);
  assert.equal(run.committed, false);
  assert.equal(run.rolledBack, true);
});

test("07 expiry at final write rolls back", async () => {
  const run = await execute({ expiredAtWrite: true });

  assert.equal(run.result.success, false);
  assert.equal(run.committed, false);
  assert.equal(run.rolledBack, true);
});

test("08 mandatory same-connection isolation guard", async () => {
  guardAllowed = false;
  guardCalls = 0;

  const mock = createMock();
  const token = createOwnerSetupToken().token;

  await assert.rejects(
    activateApprovedOwner({
      pool: mock.pool,
      token,
      password: PASSWORD
    }),
    /OWNER_ACTIVATION_FAILED_OR_UNCONFIRMED/
  );

  const state = mock.result();

  assert.equal(guardCalls, 1);
  assert.equal(state.committed, false);
  assert.equal(state.rolledBack, true);

  assert.equal(
    state.calls.some(sql =>
      sql.includes("INSERT INTO")
    ),
    false
  );

  guardAllowed = true;
});

test("09 malformed token rejected before DB", async () => {
  const mock = createMock();

  const result = await activateApprovedOwner({
    pool: mock.pool,
    token: "invalid",
    password: PASSWORD
  });

  assert.equal(result.success, false);
  assert.equal(mock.result().calls.length, 0);
});

test("10 invalid password rejected before DB", async () => {
  const mock = createMock();
  const token = createOwnerSetupToken().token;

  await assert.rejects(
    activateApprovedOwner({
      pool: mock.pool,
      token,
      password: "short"
    }),
    /INVALID_OWNER_PASSWORD/
  );

  assert.equal(mock.result().calls.length, 0);
});

test("11 DB-side expiry predicates enforced", () => {
  assert.match(
    source,
    /expires_at > clock_timestamp\(\)/g
  );

  assert.match(
    source,
    /FOR UPDATE OF i, a/
  );

  assert.match(
    source,
    /ON CONFLICT \(registration_intent_id\)/
  );
});

test("12 token and password not returned", async () => {
  const run = await execute();

  assert.deepEqual(
    Object.keys(run.result).sort(),
    ["status", "success"]
  );

  assert.equal(
    JSON.stringify(run.result).includes(PASSWORD),
    false
  );
});