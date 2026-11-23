"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  activateSelfRegisteredOwner
} = require("./registrationSelfRegisteredOwnerActivation");

const {
  hashOwnerPassword
} = require("./ownerPasswordSecurity");

const ID = "123e4567-e89b-42d3-a456-426614174000";
const PASSWORD = "ExampleSecure#2026";

async function fixture(failure) {
  const calls = [];
  const passwordHash = await hashOwnerPassword(PASSWORD);

  const client = {
    async query(sql, values) {
      calls.push(sql);

      if (sql.includes("INSERT INTO public.paisarule_owner_credentials")) {
        assert.deepEqual(values, [ID, passwordHash]);
        assert.match(sql, /approval_status = 'SELF_REGISTERED'/);
        assert.match(sql, /reservation_status = 'PENDING'/);
        assert.match(sql, /b\.access_status = 'LOCKED'/);
        assert.match(sql, /br\.access_status = 'LOCKED'/);
        assert.match(sql, /ON CONFLICT/);

        if (failure === "credential") {
          return { rowCount: 0, rows: [] };
        }

        return {
          rowCount: 1,
          rows: [{ registration_intent_id: ID }]
        };
      }

      if (sql.includes("UPDATE public.paisarule_owner_username_reservations")) {
        assert.deepEqual(values, [ID]);
        assert.match(sql, /reservation_status = 'ACTIVE'/);
        assert.match(sql, /reservation_status = 'PENDING'/);
        assert.match(sql, /approval_status = 'SELF_REGISTERED'/);

        if (failure === "username") {
          return { rowCount: 0, rows: [] };
        }

        return {
          rowCount: 1,
          rows: [{
            registration_intent_id: ID,
            username: "testowner"
          }]
        };
      }

      throw new Error("UNEXPECTED_SQL");
    }
  };

  return { client, calls, passwordHash };
}

test("self-registered credential and username activate", async () => {
  const f = await fixture();

  const result = await activateSelfRegisteredOwner({
    client: f.client,
    registrationIntentId: ID,
    passwordHash: f.passwordHash
  });

  assert.equal(result.status, "CREDENTIAL_INSERTED");
  assert.equal(f.calls.length, 2);
  assert.equal(JSON.stringify(result).includes(PASSWORD), false);
  assert.equal(
    JSON.stringify(result).includes(f.passwordHash),
    false
  );
});

test("credential insert failure prevents username update", async () => {
  const f = await fixture("credential");

  await assert.rejects(
    activateSelfRegisteredOwner({
      client: f.client,
      registrationIntentId: ID,
      passwordHash: f.passwordHash
    }),
    /SELF_OWNER_CREDENTIAL_INSERT_FAILED/
  );

  assert.equal(f.calls.length, 1);
});

test("username failure propagates to transaction owner", async () => {
  const f = await fixture("username");

  await assert.rejects(
    activateSelfRegisteredOwner({
      client: f.client,
      registrationIntentId: ID,
      passwordHash: f.passwordHash
    }),
    /SELF_OWNER_USERNAME_ACTIVATION_FAILED/
  );

  assert.equal(f.calls.length, 2);
});

test("plaintext password is rejected before SQL", async () => {
  const f = await fixture();

  const result = await activateSelfRegisteredOwner({
    client: f.client,
    registrationIntentId: ID,
    passwordHash: PASSWORD
  });

  assert.equal(result.status, "INVALID_INPUT");
  assert.equal(f.calls.length, 0);
});

test("invalid registration identity prevents SQL", async () => {
  const f = await fixture();

  const result = await activateSelfRegisteredOwner({
    client: f.client,
    registrationIntentId: "invalid",
    passwordHash: f.passwordHash
  });

  assert.equal(result.status, "INVALID_INPUT");
  assert.equal(f.calls.length, 0);
});

test("database errors propagate for caller rollback", async () => {
  const f = await fixture();

  f.client.query = async () => {
    throw new Error("SIMULATED_DB_ERROR");
  };

  await assert.rejects(
    activateSelfRegisteredOwner({
      client: f.client,
      registrationIntentId: ID,
      passwordHash: f.passwordHash
    }),
    /SIMULATED_DB_ERROR/
  );
});