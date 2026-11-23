"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(
  path.join(
    __dirname,
    "ownerWelcomeDeliveryStatusRepository.js"
  ),
  "utf8"
);

const guardPath = require.resolve(
  "./registrationAdminReviewIsolationGuard"
);

const repositoryPath = require.resolve(
  "./ownerWelcomeDeliveryStatusRepository"
);

const realGuard = require(guardPath);
const previous = require.cache[guardPath].exports;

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

let claimOwnerWelcomeDelivery;
let finalizeOwnerWelcomeDelivery;

try {
  delete require.cache[repositoryPath];

  ({
    claimOwnerWelcomeDelivery,
    finalizeOwnerWelcomeDelivery
  } = require(repositoryPath));
} finally {
  require.cache[guardPath].exports = previous;
}

const ID =
  "11111111-1111-4111-8111-111111111111";

const MESSAGE_ID =
  "11111111-1111-4111-8111-111111111112";

function mockDb(options = {}) {
  const calls = [];
  let committed = false;
  let rolledBack = false;
  let released = false;

  return {
    pool: {
      async connect() {
        return {
          async query(sql, params) {
            const statement = String(sql).trim();

            calls.push({
              sql: statement,
              params
            });

            if (statement === "BEGIN") {
              return { rows: [] };
            }

            if (statement === "COMMIT") {
              committed = true;
              return { rows: [] };
            }

            if (statement === "ROLLBACK") {
              rolledBack = true;
              return { rows: [] };
            }

            if (statement.startsWith(
              "UPDATE public.paisarule_owner_setup_invitations"
            )) {
              return {
                rows: options.noMatch
                  ? []
                  : [{ registration_intent_id: ID }]
              };
            }

            throw new Error("UNEXPECTED_SQL");
          },

          release() {
            released = true;
          }
        };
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

function claimInput(pool) {
  return {
    pool,
    registrationIntentId: ID,
    expectedStatus: "NOT_SENT",
    nextStatus: "SENDING"
  };
}

function finalizeInput(pool, status = "PROVIDER_ACCEPTED") {
  return {
    pool,
    registrationIntentId: ID,
    expectedStatus: "SENDING",
    nextStatus: status,
    providerMessageId:
      status === "PROVIDER_ACCEPTED"
        ? MESSAGE_ID
        : null
  };
}

test("01 claim NOT_SENT to SENDING", async () => {
  guardAllowed = true;
  guardCalls = 0;

  const mock = mockDb();

  const result = await claimOwnerWelcomeDelivery(
    claimInput(mock.pool)
  );

  assert.equal(result, true);
  assert.equal(mock.state().committed, true);
  assert.equal(mock.state().released, true);
  assert.equal(guardCalls, 1);
});

test("02 duplicate claim rejected by DB condition", async () => {
  const mock = mockDb({ noMatch: true });

  const result = await claimOwnerWelcomeDelivery(
    claimInput(mock.pool)
  );

  assert.equal(result, false);
  assert.equal(mock.state().committed, false);
  assert.equal(mock.state().rolledBack, true);
});

test("03 wrong status transition denied", async () => {
  const mock = mockDb();

  const result = await claimOwnerWelcomeDelivery({
    ...claimInput(mock.pool),
    nextStatus: "PROVIDER_ACCEPTED"
  });

  assert.equal(result, false);
  assert.equal(mock.state().calls.length, 0);
});

test("04 provider accepted receipt saved", async () => {
  const mock = mockDb();

  const result = await finalizeOwnerWelcomeDelivery(
    finalizeInput(mock.pool)
  );

  assert.equal(result, true);
  assert.equal(mock.state().committed, true);

  const update = mock.state().calls.find(
    item => item.sql.startsWith("UPDATE")
  );

  assert.deepEqual(
    update.params,
    [ID, "PROVIDER_ACCEPTED", MESSAGE_ID]
  );
});

test("05 delivery failure stored", async () => {
  const mock = mockDb();

  assert.equal(
    await finalizeOwnerWelcomeDelivery(
      finalizeInput(mock.pool, "DELIVERY_FAILED")
    ),
    true
  );
});

test("06 delivery uncertain stored", async () => {
  const mock = mockDb();

  assert.equal(
    await finalizeOwnerWelcomeDelivery(
      finalizeInput(mock.pool, "DELIVERY_UNCERTAIN")
    ),
    true
  );
});

test("07 malformed receipt rejected", async () => {
  const mock = mockDb();

  const result = await finalizeOwnerWelcomeDelivery({
    ...finalizeInput(mock.pool),
    providerMessageId: "invalid"
  });

  assert.equal(result, false);
  assert.equal(mock.state().calls.length, 0);
});

test("08 terminal status cannot be reused", async () => {
  const mock = mockDb({ noMatch: true });

  const result = await finalizeOwnerWelcomeDelivery(
    finalizeInput(mock.pool)
  );

  assert.equal(result, false);
  assert.equal(mock.state().rolledBack, true);
});

test("09 same-connection isolation failure rolls back", async () => {
  guardAllowed = false;
  guardCalls = 0;

  const mock = mockDb();

  await assert.rejects(
    claimOwnerWelcomeDelivery(claimInput(mock.pool)),
    /OWNER_DELIVERY_STATE_FAILED_OR_UNCONFIRMED/
  );

  assert.equal(guardCalls, 1);
  assert.equal(mock.state().committed, false);
  assert.equal(mock.state().rolledBack, true);

  assert.equal(
    mock.state().calls.some(item =>
      item.sql.startsWith("UPDATE")
    ),
    false
  );

  guardAllowed = true;
});

test("10 claim requires approved registration", () => {
  assert.match(
    source,
    /a\.approval_status = 'APPROVED'/
  );
});

test("11 claim checks expiry and unused token", () => {
  assert.match(
    source,
    /i\.expires_at > clock_timestamp\(\)/
  );

  assert.match(
    source,
    /i\.consumed_at IS NULL/
  );

  assert.match(
    source,
    /i\.revoked_at IS NULL/
  );
});

test("12 no public route or email send", () => {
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
    /delivery_status = 'SENDING'/
  );
});