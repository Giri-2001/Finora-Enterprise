"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  insertVerifiedSelfRegisteredOwnerCredentials
} = require("./registrationAutomaticCredentialAdapter");

const {
  hashOwnerPassword
} = require("./ownerPasswordSecurity");

const registration = {
  registrationIntentId: "123e4567-e89b-42d3-a456-426614174000",
  businessId: "223e4567-e89b-42d3-a456-426614174000",
  branchId: "323e4567-e89b-42d3-a456-426614174000"
};

async function fixture(failure) {
  const events = [];
  const passwordHash =
    await hashOwnerPassword("ExampleSecure#2026");

  const client = {
    async query(sql, params) {

      if (sql.includes(
        "UPDATE public.paisarule_registration_applications"
      )) {
        events.push("SELF_TRANSITION");

        assert.deepEqual(params, [
          registration.registrationIntentId,
          registration.businessId,
          registration.branchId
        ]);

        assert.match(sql, /'SELF_REGISTERED'/);
        assert.match(sql, /o\.consumed_at IS NOT NULL/);
        assert.match(sql, /i\.consumed_at IS NOT NULL/);

        if (failure === "transition") {
          return { rowCount: 0, rows: [] };
        }

        return {
          rowCount: 1,
          rows: [{
            registration_intent_id:
              registration.registrationIntentId,
            approval_status: "SELF_REGISTERED"
          }]
        };
      }

      if (sql.includes(
        "INSERT INTO public.paisarule_owner_credentials"
      )) {
        events.push("CREDENTIAL_INSERT");

        assert.deepEqual(params, [
          registration.registrationIntentId,
          passwordHash
        ]);

        assert.match(sql, /approval_status = 'SELF_REGISTERED'/);

        if (failure === "credentials") {
          return { rowCount: 0, rows: [] };
        }

        return {
          rowCount: 1,
          rows: [{
            registration_intent_id:
              registration.registrationIntentId
          }]
        };
      }

      if (sql.includes(
        "UPDATE public.paisarule_owner_username_reservations"
      )) {
        events.push("USERNAME_ACTIVE");

        assert.deepEqual(params, [
          registration.registrationIntentId
        ]);

        if (failure === "username") {
          return { rowCount: 0, rows: [] };
        }

        return {
          rowCount: 1,
          rows: [{
            registration_intent_id:
              registration.registrationIntentId,
            username: "testowner"
          }]
        };
      }

      throw new Error("UNEXPECTED_SQL");
    }
  };

  return { client, events, passwordHash };
}

test("verified Owner activation executes in exact order", async () => {
  const f = await fixture();

  const result =
    await insertVerifiedSelfRegisteredOwnerCredentials({
      client: f.client,
      registration,
      passwordHash: f.passwordHash
    });

  assert.equal(result.status, "CREDENTIAL_INSERTED");

  assert.deepEqual(f.events, [
    "SELF_TRANSITION",
    "CREDENTIAL_INSERT",
    "USERNAME_ACTIVE"
  ]);

  assert.equal(
    JSON.stringify(result).includes(f.passwordHash),
    false
  );
});

test("failed verification prevents credential creation", async () => {
  const f = await fixture("transition");

  await assert.rejects(
    insertVerifiedSelfRegisteredOwnerCredentials({
      client: f.client,
      registration,
      passwordHash: f.passwordHash
    }),
    /SELF_REGISTRATION_NOT_VERIFIED/
  );

  assert.deepEqual(f.events, ["SELF_TRANSITION"]);
});

test("failed credential insertion prevents username activation", async () => {
  const f = await fixture("credentials");

  await assert.rejects(
    insertVerifiedSelfRegisteredOwnerCredentials({
      client: f.client,
      registration,
      passwordHash: f.passwordHash
    }),
    /SELF_OWNER_CREDENTIAL_INSERT_FAILED/
  );

  assert.deepEqual(f.events, [
    "SELF_TRANSITION",
    "CREDENTIAL_INSERT"
  ]);
});

test("username failure propagates for outer rollback", async () => {
  const f = await fixture("username");

  await assert.rejects(
    insertVerifiedSelfRegisteredOwnerCredentials({
      client: f.client,
      registration,
      passwordHash: f.passwordHash
    }),
    /SELF_OWNER_USERNAME_ACTIVATION_FAILED/
  );

  assert.deepEqual(f.events, [
    "SELF_TRANSITION",
    "CREDENTIAL_INSERT",
    "USERNAME_ACTIVE"
  ]);
});

test("invalid registration blocks credential insertion", async () => {
  const f = await fixture();

  await assert.rejects(
    insertVerifiedSelfRegisteredOwnerCredentials({
      client: f.client,
      registration: {
        ...registration,
        branchId: "invalid"
      },
      passwordHash: f.passwordHash
    }),
    /SELF_REGISTRATION_NOT_VERIFIED/
  );

  assert.deepEqual(f.events, []);
});

test("missing database client rejects activation", async () => {
  const f = await fixture();

  await assert.rejects(
    insertVerifiedSelfRegisteredOwnerCredentials({
      registration,
      passwordHash: f.passwordHash
    }),
    /DATABASE_CLIENT_REQUIRED/
  );

  assert.deepEqual(f.events, []);
});