"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  insertRegistrationUsernameReservation
} = require("./registrationUsernameReservationAtomicInsert");

const intent = "550e8400-e29b-41d4-a716-446655440000";
const username = "giriowner";

test("R34-01 inserts PENDING username using supplied client", async () => {
  const queries = [];

  const client = {
    async query(sql, params) {
      queries.push({ sql, params });

      return {
        rowCount: 1,
        rows: [{
          username,
          registration_intent_id: intent,
          reservation_status: "PENDING"
        }]
      };
    }
  };

  const result = await insertRegistrationUsernameReservation({
    client,
    registrationIntentId: intent,
    username
  });

  assert.equal(result.status, "RESERVED");
  assert.equal(result.registrationIntentId, intent);
  assert.equal(queries.length, 1);

  assert.match(
    queries[0].sql,
    /INSERT INTO public\.paisarule_owner_username_reservations/
  );

  assert.deepEqual(queries[0].params, [username, intent]);
  assert.match(queries[0].sql, /'PENDING'/);
});

test("R34-02 invalid username performs no database IO", async () => {
  let calls = 0;

  const client = {
    async query() {
      calls++;
      throw new Error("SHOULD_NOT_QUERY");
    }
  };

  const result = await insertRegistrationUsernameReservation({
    client,
    registrationIntentId: intent,
    username: "BAD USER"
  });

  assert.equal(result.status, "INVALID_USERNAME");
  assert.equal(calls, 0);
});

test("R34-03 invalid registration intent performs no IO", async () => {
  let calls = 0;

  const client = {
    async query() {
      calls++;
      throw new Error("SHOULD_NOT_QUERY");
    }
  };

  const result = await insertRegistrationUsernameReservation({
    client,
    registrationIntentId: "invalid",
    username
  });

  assert.equal(result.status, "INVALID_REGISTRATION_REFERENCE");
  assert.equal(calls, 0);
});

test("R34-04 duplicate username database conflict propagates", async () => {
  const conflict = Object.assign(
    new Error("DUPLICATE_USERNAME"),
    { code: "23505" }
  );

  const client = {
    async query() {
      throw conflict;
    }
  };

  await assert.rejects(
    insertRegistrationUsernameReservation({
      client,
      registrationIntentId: intent,
      username
    }),
    error => error === conflict && error.code === "23505"
  );
});

test("R34-05 malformed insert result is rejected", async () => {
  const client = {
    async query() {
      return {
        rowCount: 0,
        rows: []
      };
    }
  };

  await assert.rejects(
    insertRegistrationUsernameReservation({
      client,
      registrationIntentId: intent,
      username
    }),
    /USERNAME_RESERVATION_INSERT_CONFLICT/
  );
});

test("R34-06 reservation does not own transaction boundaries", async () => {
  const statements = [];

  const client = {
    async query(sql) {
      statements.push(sql);

      return {
        rowCount: 1,
        rows: [{
          username,
          registration_intent_id: intent,
          reservation_status: "PENDING"
        }]
      };
    }
  };

  await insertRegistrationUsernameReservation({
    client,
    registrationIntentId: intent,
    username
  });

  assert.equal(statements.length, 1);

  assert.doesNotMatch(
    statements[0],
    /\b(BEGIN|COMMIT|ROLLBACK)\b/i
  );
});