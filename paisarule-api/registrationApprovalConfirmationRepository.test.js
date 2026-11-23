"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  loadApprovedRegistration,
  claimApprovalConfirmation,
  finalizeApprovalConfirmation
} = require("./registrationApprovalConfirmationRepository");

const id = "b530e5fd-68ec-4776-bff8-4c62b706c896";
const msg = "11111111-2222-4333-8444-555555555555";

test("Load requires a database pool", async () => {
  await assert.rejects(
    loadApprovedRegistration({
      registrationIntentId: id
    }),
    /DATABASE_POOL_REQUIRED/
  );
});

test("Approved Owner details loaded", async () => {
  const pool = {
    async query(sql, args) {
      assert.match(sql, /APPROVED/);
      assert.match(sql, /registration_application_profiles/);
      assert.deepEqual(args, [id]);

      return {
        rows: [{
          registrationIntentId: id,
          approvalStatus: "APPROVED",
          email: "synthetic.test@gmail.com",
          businessName: "Test Business",
          ownerName: "Test Owner"
        }]
      };
    }
  };

  const owner = await loadApprovedRegistration({
    pool,
    registrationIntentId: id
  });

  assert.equal(owner.approvalStatus, "APPROVED");
  assert.equal(Object.isFrozen(owner), true);
});

test("Non-approved Owner is unavailable", async () => {
  const pool = {
    async query() {
      return { rows: [] };
    }
  };

  const result = await loadApprovedRegistration({
    pool,
    registrationIntentId: id
  });

  assert.equal(result, null);
});

test("First atomic claim succeeds", async () => {
  const pool = {
    async query(sql, args) {
      assert.match(sql, /ON CONFLICT/);
      assert.match(sql, /APPROVED/);
      assert.deepEqual(args, [id]);
      return { rowCount: 1 };
    }
  };

  const result = await claimApprovalConfirmation({
    pool,
    registrationIntentId: id,
    expectedStatus: "NOT_SENT",
    nextStatus: "SENDING"
  });

  assert.equal(result, true);
});

test("Repeated claim cannot send twice", async () => {
  const pool = {
    async query() {
      return { rowCount: 0 };
    }
  };

  const result = await claimApprovalConfirmation({
    pool,
    registrationIntentId: id,
    expectedStatus: "NOT_SENT",
    nextStatus: "SENDING"
  });

  assert.equal(result, false);
});

test("Invalid claim transition rejected", async () => {
  const pool = {
    async query() {
      throw new Error("SHOULD_NOT_QUERY");
    }
  };

  const result = await claimApprovalConfirmation({
    pool,
    registrationIntentId: id,
    expectedStatus: "DELIVERY_FAILED",
    nextStatus: "SENDING"
  });

  assert.equal(result, false);
});

test("Provider acceptance persists message ID", async () => {
  const pool = {
    async query(sql, args) {
      assert.match(sql, /delivery_status = 'SENDING'/);
      assert.deepEqual(args, [
        id, "PROVIDER_ACCEPTED", msg
      ]);
      return { rowCount: 1 };
    }
  };

  const result = await finalizeApprovalConfirmation({
    pool,
    registrationIntentId: id,
    expectedStatus: "SENDING",
    nextStatus: "PROVIDER_ACCEPTED",
    providerMessageId: msg
  });

  assert.equal(result, true);
});

test("Uncertain response has no provider ID", async () => {
  const pool = {
    async query(sql, args) {
      assert.deepEqual(args, [
        id, "DELIVERY_UNCERTAIN", null
      ]);
      return { rowCount: 1 };
    }
  };

  assert.equal(
    await finalizeApprovalConfirmation({
      pool,
      registrationIntentId: id,
      expectedStatus: "SENDING",
      nextStatus: "DELIVERY_UNCERTAIN",
      providerMessageId: null
    }),
    true
  );
});

test("Invalid provider message ID rejected", async () => {
  const pool = {
    async query() {
      throw new Error("SHOULD_NOT_QUERY");
    }
  };

  assert.equal(
    await finalizeApprovalConfirmation({
      pool,
      registrationIntentId: id,
      expectedStatus: "SENDING",
      nextStatus: "PROVIDER_ACCEPTED",
      providerMessageId: "invalid"
    }),
    false
  );
});

test("Terminal status cannot finalize twice", async () => {
  const pool = {
    async query() {
      return { rowCount: 0 };
    }
  };

  assert.equal(
    await finalizeApprovalConfirmation({
      pool,
      registrationIntentId: id,
      expectedStatus: "SENDING",
      nextStatus: "DELIVERY_FAILED",
      providerMessageId: null
    }),
    false
  );
});