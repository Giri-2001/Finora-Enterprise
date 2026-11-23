"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(
  path.join(
    __dirname,
    "ownerInvitationIssuanceRepository.js"
  ),
  "utf8"
);

const guardPath = require.resolve(
  "./registrationAdminReviewIsolationGuard"
);

const repositoryPath = require.resolve(
  "./ownerInvitationIssuanceRepository"
);

const realGuard = require(guardPath);
const previousExports = require.cache[guardPath].exports;

let guardAllowed = true;
let guardCalls = 0;

require.cache[guardPath].exports = {
  ...realGuard,
  assertIsolatedRegistrationReviewClient:
    async () => {
      guardCalls++;

      if (!guardAllowed) {
        throw new Error("MOCK_GUARD_DENIED");
      }
    }
};

let issueApprovedOwnerInvitation;

try {
  delete require.cache[repositoryPath];

  ({
    issueApprovedOwnerInvitation
  } = require(repositoryPath));
} finally {
  require.cache[guardPath].exports =
    previousExports;
}

const ID =
  "11111111-1111-4111-8111-111111111111";

function mockDb(options = {}) {
  const calls = [];
  let committed = false;
  let rolledBack = false;
  let released = false;

  const client = {
    async query(sql) {
      const query = String(sql).trim();
      calls.push(query);

      if (query === "BEGIN") {
        return { rows: [] };
      }

      if (query === "COMMIT") {
        committed = true;
        return { rows: [] };
      }

      if (query === "ROLLBACK") {
        rolledBack = true;
        return { rows: [] };
      }

      if (query.includes("FOR UPDATE OF a")) {
        if (options.missing) {
          return { rows: [] };
        }

        return {
          rows: [{
            registration_intent_id: ID,
            approval_status:
              options.status || "APPROVED",
            owner_email: "testowner@gmail.com",
            business_name: "Test Business 1",
            branch_area: "Test Branch 1",
            username: "testowner",
            has_invitation:
              options.hasInvitation === true,
            has_credentials:
              options.hasCredentials === true
          }]
        };
      }

      if (query.startsWith(
        "INSERT INTO"
      )) {
        return {
          rows: options.insertConflict
            ? []
            : [{
                registration_intent_id: ID,
                expires_at: new Date(
                  Date.now() + 86400000
                )
              }]
        };
      }

      throw new Error("UNEXPECTED_SQL");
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

    state() {
      return {
        calls,
        committed,
        rolledBack,
        released
      };
    }
  };
}

async function execute(options = {}) {
  guardAllowed = true;
  guardCalls = 0;

  const mock = mockDb(options);

  const result =
    await issueApprovedOwnerInvitation({
      pool: mock.pool,
      authorized: true,
      registrationIntentId: ID
    });

  return {
    result,
    ...mock.state()
  };
}

test("01 approved owner invitation created", async () => {
  const run = await execute();

  assert.equal(run.result.success, true);
  assert.equal(
    run.result.status,
    "INVITATION_CREATED"
  );
  assert.equal(run.committed, true);
  assert.equal(run.released, true);
  assert.equal(guardCalls, 1);

  assert.equal(
    new URL(run.result.setupUrl).hostname,
    "paisarule.com"
  );

  assert.equal(
    run.result.username,
    "testowner"
  );
});

test("02 pending application denied", async () => {
  const run = await execute({
    status: "PENDING"
  });

  assert.equal(run.result.success, false);
  assert.equal(run.committed, false);
  assert.equal(run.rolledBack, true);
});

test("03 existing invitation blocks duplicate", async () => {
  const run = await execute({
    hasInvitation: true
  });

  assert.equal(
    run.result.status,
    "INVITATION_ALREADY_EXISTS"
  );
  assert.equal(run.committed, false);
});

test("04 existing credentials block issuance", async () => {
  const run = await execute({
    hasCredentials: true
  });

  assert.equal(
    run.result.status,
    "ALREADY_ACTIVATED"
  );
  assert.equal(run.committed, false);
});

test("05 missing registration is rejected", async () => {
  const run = await execute({
    missing: true
  });

  assert.equal(run.result.status, "NOT_FOUND");
  assert.equal(run.committed, false);
});

test("06 concurrent insert conflict denied", async () => {
  const run = await execute({
    insertConflict: true
  });

  assert.equal(run.result.success, false);
  assert.equal(run.committed, false);
  assert.equal(run.rolledBack, true);
});

test("07 admin authorization mandatory", async () => {
  const mock = mockDb();

  await assert.rejects(
    issueApprovedOwnerInvitation({
      pool: mock.pool,
      authorized: false,
      registrationIntentId: ID
    }),
    /ADMIN_AUTHORIZATION_REQUIRED/
  );

  assert.equal(mock.state().calls.length, 0);
});

test("08 UUID validation before database", async () => {
  const mock = mockDb();

  await assert.rejects(
    issueApprovedOwnerInvitation({
      pool: mock.pool,
      authorized: true,
      registrationIntentId: "not-uuid"
    }),
    /INVALID_REGISTRATION_INTENT_ID/
  );

  assert.equal(mock.state().calls.length, 0);
});

test("09 DB isolation guard fails closed", async () => {
  guardAllowed = false;
  guardCalls = 0;

  const mock = mockDb();

  await assert.rejects(
    issueApprovedOwnerInvitation({
      pool: mock.pool,
      authorized: true,
      registrationIntentId: ID
    }),
    /OWNER_INVITATION_FAILED_OR_UNCONFIRMED/
  );

  const state = mock.state();

  assert.equal(guardCalls, 1);
  assert.equal(state.committed, false);
  assert.equal(state.rolledBack, true);

  assert.equal(
    state.calls.some(
      q => q.includes("INSERT INTO")
    ),
    false
  );

  guardAllowed = true;
});

test("10 token hash only stored in SQL", () => {
  assert.match(
    source,
    /generated\.tokenHash/
  );

  assert.doesNotMatch(
    source,
    /INSERT INTO[\s\S]*raw_token/
  );
});

test("11 locked approval and no overwrite", () => {
  assert.match(
    source,
    /FOR UPDATE OF a/
  );

  assert.match(
    source,
    /ON CONFLICT \(registration_intent_id\)/
  );

  assert.match(
    source,
    /DO NOTHING/
  );
});

test("12 no email or public API wiring", () => {
  assert.doesNotMatch(
    source,
    /api\.resend\.com/
  );

  assert.doesNotMatch(
    source,
    /createServer\(|app\.post\(/
  );

  assert.match(
    source,
    /NOT_SENT/
  );
});