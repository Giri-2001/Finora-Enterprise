"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  finalizeRegistrationOtpDelivery: finalize
} = require("./registrationOtpDeliveryEvidenceAtomic");

const ID = "123e4567-e89b-42d3-a456-426614174000";
const REQUEST = "123e4567-e89b-42d3-a456-426614174001";
const CHALLENGE = "123e4567-e89b-42d3-a456-426614174002";

function fixture(overrides = {}) {
  return {
    registrationIntentId: ID,
    requestId: REQUEST,
    challengeId: CHALLENGE,
    outcome: "SENT",
    providerMessageId: "provider-message-001",
    ...overrides
  };
}

function setup(options = {}) {
  const state = {
    calls: 0,
    sql: null,
    params: null
  };

  const client = {
    async query(sql, params) {
      state.calls++;
      state.sql = sql;
      state.params = params;

      if (options.dbError) {
        throw new Error("DATABASE_FAILURE");
      }

      if (options.invalidResult) {
        return { rowCount: 2, rows: [] };
      }

      if (options.stale) {
        return { rowCount: 0, rows: [] };
      }

      return {
        rowCount: 1,
        rows: [{
          request_id: params[1],
          challenge_id: params[2],
          delivery_status: params[3]
        }]
      };
    }
  };

  return { client, state };
}

test("01 provider acceptance finalizes SENT", async () => {
  const { client } = setup();

  const result = await finalize({
    client,
    ...fixture()
  });

  assert.deepEqual(result, {
    status: "FINALIZED",
    deliveryStatus: "SENT"
  });
});

test("02 provider failure finalizes FAILED", async () => {
  const { client, state } = setup();

  const result = await finalize({
    client,
    ...fixture({
      outcome: "FAILED",
      providerMessageId: null
    })
  });

  assert.equal(result.deliveryStatus, "FAILED");
  assert.equal(state.params[4], null);
});

test("03 invalid UUID rejected before SQL", async () => {
  const { client, state } = setup();

  const result = await finalize({
    client,
    ...fixture({ challengeId: "bad-id" })
  });

  assert.equal(result.status, "INVALID_REQUEST");
  assert.equal(state.calls, 0);
});

test("04 unknown state rejected before SQL", async () => {
  const { client, state } = setup();

  const result = await finalize({
    client,
    ...fixture({ outcome: "RESERVED" })
  });

  assert.equal(
    result.status,
    "INVALID_DELIVERY_OUTCOME"
  );
  assert.equal(state.calls, 0);
});

test("05 SENT without receipt rejected", async () => {
  const { client, state } = setup();

  const result = await finalize({
    client,
    ...fixture({ providerMessageId: null })
  });

  assert.equal(
    result.status,
    "INVALID_PROVIDER_EVIDENCE"
  );
  assert.equal(state.calls, 0);
});

test("06 stale response cannot finalize", async () => {
  const { client } = setup({ stale: true });

  const result = await finalize({
    client,
    ...fixture()
  });

  assert.equal(result.status, "STALE_OR_FINALIZED");
});

test("07 SQL guards exact current challenge", async () => {
  const { client, state } = setup();

  await finalize({
    client,
    ...fixture()
  });

  assert.match(
    state.sql,
    /otp\.registration_intent_id = \$1/
  );

  assert.match(
    state.sql,
    /delivery\.request_id = \$2/
  );

  assert.match(
    state.sql,
    /delivery\.challenge_id = \$3/
  );

  assert.match(
    state.sql,
    /delivery\.delivery_status = 'RESERVED'/
  );

  assert.match(
    state.sql,
    /otp\.request_id = delivery\.request_id/
  );

  assert.match(
    state.sql,
    /otp\.challenge_id = delivery\.challenge_id/
  );
});

test("08 database error propagates", async () => {
  const { client } = setup({ dbError: true });

  await assert.rejects(
    finalize({ client, ...fixture() }),
    /DATABASE_FAILURE/
  );
});

test("09 invalid SQL result rejected", async () => {
  const { client } = setup({
    invalidResult: true
  });

  await assert.rejects(
    finalize({ client, ...fixture() }),
    /DELIVERY_UPDATE_CONFLICT/
  );
});

test("10 exact parameters and no OTP code", async () => {
  const { client, state } = setup();

  await finalize({
    client,
    ...fixture()
  });

  assert.deepEqual(state.params, [
    ID,
    REQUEST,
    CHALLENGE,
    "SENT",
    "provider-message-001"
  ]);

  assert.equal(state.calls, 1);
  assert.equal(
    state.sql.includes("otp_digest"),
    false
  );
});