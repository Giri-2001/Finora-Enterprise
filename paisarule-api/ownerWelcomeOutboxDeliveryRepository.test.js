"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  claimOwnerWelcomeOutbox,
  finalizeOwnerWelcomeOutbox
} = require("./ownerWelcomeOutboxDeliveryRepository");

const id =
  "123e4567-e89b-42d3-a456-426614174000";

const claimId =
  "123e4567-e89b-42d3-a456-426614174002";

function fixture({
  claimable = true,
  finalizable = true,
  invitationFinalizable = true,
  badEnvelope = false
} = {}) {
  const calls = [];

  const client = {
    async query(sql, params) {
      calls.push(sql);

      if (
        sql === "BEGIN" ||
        sql === "COMMIT" ||
        sql === "ROLLBACK"
      ) {
        return { rows: [] };
      }

      if (
        sql.includes("UPDATE") &&
        sql.includes(
          "public.paisarule_owner_welcome_outbox"
        ) &&
        sql.includes("delivery_status = 'SENDING'")
        && sql.includes("encrypted_payload")
      ) {
        return {
          rows: claimable
            ? [{
                registration_intent_id: id,
                encrypted_payload:
                  badEnvelope ? {} : {
                    version: 1,
                    keyId: "testkey"
                  },
                claim_id: params[1]
              }]
            : []
        };
      }

      if (
        sql.includes("UPDATE") &&
        sql.includes(
          "public.paisarule_owner_welcome_outbox"
        )
      ) {
        assert.match(sql, /claim_id = \$4::uuid/);

        return {
          rows:
            finalizable && params[3] === claimId
              ? [{ registration_intent_id: id }]
              : []
        };
      }

      if (
        sql.includes("UPDATE") &&
        sql.includes(
          "public.paisarule_owner_setup_invitations"
        )
      ) {
        return {
          rows: invitationFinalizable
            ? [{ registration_intent_id: id }]
            : []
        };
      }

      throw new Error("UNEXPECTED_SQL");
    },

    release() {
      calls.push("RELEASE");
    }
  };

  return {
    args: {
      pool: {
        async connect() {
          return client;
        }
      },
      authorized: true,
      registrationIntentId: id,
      claimId,
      isolationGuard: async () => {
        calls.push("ISOLATION_GUARD");
      }
    },
    calls
  };
}

test("claims NOT_SENT and returns encrypted envelope", async () => {
  const x = fixture();

  const result = await claimOwnerWelcomeOutbox(x.args);

  assert.equal(result.status, "CLAIMED");
  assert.match(
    result.claimId,
    /^[0-9a-f]{8}-[0-9a-f-]{27,}$/
  );
  assert.equal(result.encryptedPayload.version, 1);
  assert.ok(x.calls.includes("COMMIT"));
  assert.ok(x.calls.includes("RELEASE"));
});

test("claim SQL requires approved unexpired owner", async () => {
  const x = fixture();

  await claimOwnerWelcomeOutbox(x.args);

  const sql = x.calls.find(
    item => item.includes("encrypted_payload")
  );

  assert.match(sql, /approval_status = 'APPROVED'/);
  assert.match(sql, /expires_at > clock_timestamp/);
  assert.match(sql, /owner_credentials/);
});

test("unclaimable outbox never sends payload", async () => {
  const x = fixture({ claimable: false });

  const result = await claimOwnerWelcomeOutbox(x.args);

  assert.equal(result.status, "OUTBOX_NOT_CLAIMABLE");
  assert.equal(result.encryptedPayload, undefined);
});

test("invalid envelope rolls back claim", async () => {
  const x = fixture({ badEnvelope: true });

  await assert.rejects(
    claimOwnerWelcomeOutbox(x.args),
    /OUTBOX_TRANSACTION_FAILED_OR_UNCONFIRMED/
  );

  assert.ok(x.calls.includes("ROLLBACK"));
  assert.ok(!x.calls.includes("COMMIT"));
});

test("successful delivery finalizes both states", async () => {
  const x = fixture();

  const result = await finalizeOwnerWelcomeOutbox({
    ...x.args,
    nextStatus: "PROVIDER_ACCEPTED",
    providerMessageId: "provider_message_123"
  });

  assert.equal(result.status, "PROVIDER_ACCEPTED");
  assert.ok(x.calls.includes("COMMIT"));
});

test("uncertain delivery is finalized without receipt", async () => {
  const x = fixture();

  const result = await finalizeOwnerWelcomeOutbox({
    ...x.args,
    nextStatus: "DELIVERY_UNCERTAIN"
  });

  assert.equal(result.status, "DELIVERY_UNCERTAIN");
});

test("invitation conflict rolls back outbox update", async () => {
  const x = fixture({
    invitationFinalizable: false
  });

  await assert.rejects(
    finalizeOwnerWelcomeOutbox({
      ...x.args,
      nextStatus: "DELIVERY_FAILED"
    }),
    /OUTBOX_TRANSACTION_FAILED_OR_UNCONFIRMED/
  );

  assert.ok(x.calls.includes("ROLLBACK"));
  assert.ok(!x.calls.includes("COMMIT"));
});

test("unauthorized caller never connects", async () => {
  const x = fixture();

  const result = await claimOwnerWelcomeOutbox({
    ...x.args,
    authorized: false
  });

  assert.equal(result.status, "UNAUTHORIZED");
  assert.deepEqual(x.calls, []);
});

test("invalid receipt fails before database connection", async () => {
  const x = fixture();

  const result = await finalizeOwnerWelcomeOutbox({
    ...x.args,
    nextStatus: "PROVIDER_ACCEPTED",
    providerMessageId: null
  });

  assert.equal(result.status, "INVALID_PROVIDER_RECEIPT");
  assert.deepEqual(x.calls, []);
});

test("isolation guard runs before protected SQL", async () => {
  const x = fixture();

  await claimOwnerWelcomeOutbox(x.args);

  assert.equal(x.calls[0], "BEGIN");
  assert.equal(x.calls[1], "ISOLATION_GUARD");
});

test("source does not authorize automatic retry", () => {
  const fs = require("node:fs");
  const path = require("node:path");

  const source = fs.readFileSync(
    path.join(
      __dirname,
      "ownerWelcomeOutboxDeliveryRepository.js"
    ),
    "utf8"
  );

  assert.match(
    source,
    /delivery_status = 'NOT_SENT'/
  );

  assert.doesNotMatch(
    source,
    /SET delivery_status = 'NOT_SENT'/
  );
});

test("missing claim ID cannot finalize", async () => {
  const x = fixture();

  const result = await finalizeOwnerWelcomeOutbox({
    ...x.args,
    claimId: undefined,
    nextStatus: "DELIVERY_FAILED"
  });

  assert.equal(result.status, "INVALID_CLAIM_ID");
  assert.deepEqual(x.calls, []);
});

test("wrong worker claim ID cannot finalize", async () => {
  const x = fixture();

  const result = await finalizeOwnerWelcomeOutbox({
    ...x.args,
    claimId: "123e4567-e89b-42d3-a456-426614174099",
    nextStatus: "DELIVERY_FAILED"
  });

  assert.equal(result.status, "OUTBOX_NOT_FINALIZABLE");
  assert.ok(x.calls.includes("COMMIT"));
});

test("claim SQL stores unique worker ownership", async () => {
  const x = fixture();

  const result = await claimOwnerWelcomeOutbox(x.args);

  assert.equal(result.status, "CLAIMED");

  const claimSql = x.calls.find(value =>
    value.includes("SET delivery_status = 'SENDING'")
  );

  assert.match(claimSql, /claim_id = \$2::uuid/);
});