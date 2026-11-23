"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  insertOwnerCredentialForApprovedApplication
} = require("./registrationOwnerCredentialInsert");

const {
  hashOwnerPassword
} = require("./ownerPasswordSecurity");

const ID = "123e4567-e89b-42d3-a456-426614174000";
const PASSWORD = "ExampleSecure#2026";

async function validHash() {
  return hashOwnerPassword(PASSWORD);
}

test("approved application insert is parameterized", async () => {
  const passwordHash = await validHash();
  let calls = 0;

  const client = {
    async query(sql, values) {
      calls++;

      assert.match(
        sql,
        /approval_status\s*=\s*'APPROVED'/
      );

      assert.match(
        sql,
        /ON CONFLICT\s*\(registration_intent_id\)/
      );

      assert.match(
        sql,
        /registration_application_profiles/
      );

      assert.match(
        sql,
        /owner_username_reservations/
      );

      assert.deepEqual(values, [ID, passwordHash]);

      return {
        rowCount: 1,
        rows: [{ registration_intent_id: ID }]
      };
    }
  };

  const result =
    await insertOwnerCredentialForApprovedApplication({
      client,
      registrationIntentId: ID,
      passwordHash
    });

  assert.equal(result.status, "CREDENTIAL_INSERTED");
  assert.equal(calls, 1);
});

test("ineligible or duplicate insertion is rejected", async () => {
  const result =
    await insertOwnerCredentialForApprovedApplication({
      client: {
        async query() {
          return { rowCount: 0, rows: [] };
        }
      },
      registrationIntentId: ID,
      passwordHash: await validHash()
    });

  assert.equal(
    result.status,
    "NOT_ELIGIBLE_OR_ALREADY_EXISTS"
  );
});

test("invalid UUID fails before querying database", async () => {
  let called = false;

  const result =
    await insertOwnerCredentialForApprovedApplication({
      client: {
        async query() {
          called = true;
        }
      },
      registrationIntentId: "invalid",
      passwordHash: await validHash()
    });

  assert.equal(result.status, "INVALID_INPUT");
  assert.equal(called, false);
});

test("plaintext password is rejected before SQL", async () => {
  let called = false;

  const result =
    await insertOwnerCredentialForApprovedApplication({
      client: {
        async query() {
          called = true;
        }
      },
      registrationIntentId: ID,
      passwordHash: PASSWORD
    });

  assert.equal(result.status, "INVALID_INPUT");
  assert.equal(called, false);
});

test("database uncertainty fails closed", async () => {
  await assert.rejects(
    insertOwnerCredentialForApprovedApplication({
      client: {
        async query() {
          return { rowCount: 1, rows: [] };
        }
      },
      registrationIntentId: ID,
      passwordHash: await validHash()
    }),
    /CREDENTIAL_INSERT_UNCONFIRMED/
  );
});

test("database errors propagate to transaction owner", async () => {
  await assert.rejects(
    insertOwnerCredentialForApprovedApplication({
      client: {
        async query() {
          throw new Error("SIMULATED_DB_ERROR");
        }
      },
      registrationIntentId: ID,
      passwordHash: await validHash()
    }),
    /SIMULATED_DB_ERROR/
  );
});