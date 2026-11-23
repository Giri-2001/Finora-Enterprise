"use strict";

const assert = require("node:assert/strict");

const {
  createRegistrationIntentCredential,
  authorizeRegistrationIntent
} = require("./registrationIntentAuth");

const intentId =
  "11111111-1111-4111-8111-111111111111";

const otherIntentId =
  "22222222-2222-4222-8222-222222222222";

const secret = "intent-auth-test-" + "x".repeat(48);
const now = 1800000000000;

let total = 0;
let failed = 0;

function credential(overrides = {}) {
  return createRegistrationIntentCredential({
    registrationIntentId: intentId,
    email: "OWNER@GMAIL.COM",
    tokenSecret: secret,
    ...overrides
  });
}

function fixture({
  revoked = false,
  consumed = false,
  expired = false,
  missing = false,
  malformedDigest = false,
  queryFailure = false
} = {}) {
  const auth = credential();
  const calls = [];

  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });

      if (queryFailure) {
        throw new Error("MOCK_DATABASE_FAILURE");
      }

      assert.ok(
        sql.includes(
          "FROM paisarule_registration_intents"
        )
      );

      assert.ok(sql.includes("FOR UPDATE"));

      assert.deepEqual(params, [
        intentId,
        "owner@gmail.com"
      ]);

      if (missing) {
        return { rows: [], rowCount: 0 };
      }

      return {
        rows: [{
          registration_intent_id: intentId,
          email: "owner@gmail.com",
          token_digest: malformedDigest
            ? "invalid"
            : auth.tokenDigest,
          expires_at: new Date(
            now + (expired ? -1 : 3600000)
          ),
          revoked_at: revoked
            ? new Date(now - 1000)
            : null,
          consumed_at: consumed
            ? new Date(now - 1000)
            : null,
          database_now: new Date(now)
        }],
        rowCount: 1
      };
    }
  };

  return { client, auth, calls };
}

function args(x, overrides = {}) {
  return {
    client: x.client,
    registrationIntentId: intentId,
    email: "owner@gmail.com",
    bearerToken: x.auth.bearerToken,
    tokenSecret: secret,
    ...overrides
  };
}

async function check(name, fn) {
  total++;

  try {
    await fn();
    console.log("PASS: " + name);
  } catch (error) {
    failed++;
    console.error(
      "FAIL: " + name + " - " + error.message
    );
  }
}

async function run() {
  await check("Token has 256-bit random length", async () => {
    const x = credential();

    assert.match(x.bearerToken, /^[a-f0-9]{64}$/);
    assert.match(x.tokenDigest, /^[a-f0-9]{64}$/);
    assert.notEqual(x.bearerToken, x.tokenDigest);
  });

  await check("Independent tokens generated", async () => {
    const a = credential();
    const b = credential();

    assert.notEqual(a.bearerToken, b.bearerToken);
  });

  await check("Correct token authorizes intent", async () => {
    const x = fixture();
    const r = await authorizeRegistrationIntent(args(x));

    assert.equal(r.status, "AUTHORIZED");
    assert.equal(r.registrationIntentId, intentId);
    assert.equal(r.email, "owner@gmail.com");
  });

  await check("Wrong token rejected", async () => {
    const x = fixture();

    const r = await authorizeRegistrationIntent(
      args(x, { bearerToken: "f".repeat(64) })
    );

    assert.equal(r.status, "UNAUTHORIZED");
  });

  await check("Revoked intent rejected", async () => {
    const x = fixture({ revoked: true });
    const r = await authorizeRegistrationIntent(args(x));

    assert.equal(r.status, "REVOKED");
  });

  await check("Consumed intent rejected", async () => {
    const x = fixture({ consumed: true });
    const r = await authorizeRegistrationIntent(args(x));

    assert.equal(r.status, "CONSUMED");
  });

  await check("Expired intent rejected", async () => {
    const x = fixture({ expired: true });
    const r = await authorizeRegistrationIntent(args(x));

    assert.equal(r.status, "EXPIRED");
  });

  await check("Missing intent rejected", async () => {
    const x = fixture({ missing: true });
    const r = await authorizeRegistrationIntent(args(x));

    assert.equal(r.status, "UNAUTHORIZED");
  });

  await check("Invalid token rejected before SQL", async () => {
    const x = fixture();

    const r = await authorizeRegistrationIntent(
      args(x, { bearerToken: "invalid" })
    );

    assert.equal(r.status, "INVALID_REQUEST");
    assert.equal(x.calls.length, 0);
  });

  await check("Invalid Gmail rejected before SQL", async () => {
    const x = fixture();

    const r = await authorizeRegistrationIntent(
      args(x, { email: "owner@example.com" })
    );

    assert.equal(r.status, "INVALID_REQUEST");
    assert.equal(x.calls.length, 0);
  });

  await check("Malformed stored hash fails closed", async () => {
    const x = fixture({ malformedDigest: true });

    await assert.rejects(
      authorizeRegistrationIntent(args(x)),
      /INVALID_STORED_TOKEN_DIGEST/
    );
  });

  await check("No token or digest in SQL parameters", async () => {
    const x = fixture();

    await authorizeRegistrationIntent(args(x));

    assert.equal(x.calls.length, 1);

    const params = JSON.stringify(x.calls[0].params);

    assert.equal(params.includes(x.auth.bearerToken), false);
    assert.equal(params.includes(x.auth.tokenDigest), false);
  });

  await check("No transaction boundary inside helper", async () => {
    const x = fixture();

    await authorizeRegistrationIntent(args(x));

    assert.equal(
      x.calls.some(c =>
        ["BEGIN", "COMMIT", "ROLLBACK"].includes(c.sql)
      ),
      false
    );
  });

  await check("Database errors propagate", async () => {
    const x = fixture({ queryFailure: true });

    await assert.rejects(
      authorizeRegistrationIntent(args(x)),
      /MOCK_DATABASE_FAILURE/
    );
  });

  await check("Token scoped to original intent ID", async () => {
    const x = credential();
    const other = credential({
      registrationIntentId: otherIntentId
    });

    // The new intent must have a distinct digest
    // even when the same bearer value is supplied.
    // Validate by attempting authorization using
    // the original token against the second intent.
    const client = {
      async query(sql, params) {
        assert.deepEqual(params, [
          otherIntentId,
          "owner@gmail.com"
        ]);

        return {
          rows: [{
            registration_intent_id: otherIntentId,
            email: "owner@gmail.com",
            token_digest: other.tokenDigest,
            expires_at: new Date(now + 3600000),
            revoked_at: null,
            consumed_at: null,
            database_now: new Date(now)
          }]
        };
      }
    };

    const r = await authorizeRegistrationIntent({
      client,
      registrationIntentId: otherIntentId,
      email: "owner@gmail.com",
      bearerToken: x.bearerToken,
      tokenSecret: secret
    });

    assert.equal(r.status, "UNAUTHORIZED");
  });

  console.log("");
  console.log("TOTAL_TESTS=" + total);
  console.log("FAILED_TESTS=" + failed);
  console.log(
    "INTENT_AUTH_RESULT=" +
    (failed === 0 ? "PASS" : "FAIL")
  );

  if (failed > 0) {
    process.exitCode = 1;
  }
}

run().catch(error => {
  console.error("FAIL: Test runner " + error.message);
  process.exitCode = 1;
});