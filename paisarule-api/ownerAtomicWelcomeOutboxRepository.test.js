"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
  createAtomicWelcomeInvitation
} = require("./ownerAtomicWelcomeOutboxRepository");

const {
  decryptWelcomePayload
} = require("./ownerWelcomeOutboxCrypto");

const id =
  "123e4567-e89b-42d3-a456-426614174000";

function fixture({
  approved = true,
  activated = false,
  invitationExists = false,
  outboxFails = false,
  outboxThrows = false
} = {}) {
  const calls = [];
  const key = crypto.randomBytes(32);
  let capturedEnvelope = null;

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
        sql.includes("approval_status") &&
        sql.includes("FOR UPDATE")
      ) {
        return {
          rows: [{
            registration_intent_id: id,
            approval_status:
              approved ? "APPROVED" : "PENDING"
          }]
        };
      }

      if (
        sql.includes(
          "FROM public.paisarule_owner_credentials"
        )
      ) {
        return {
          rows: activated ? [{ one: 1 }] : []
        };
      }

      if (sql.includes("clock_timestamp() AS db_now")) {
        return {
          rows: [{
            db_now: "2029-01-01T00:00:00.000Z"
          }]
        };
      }

      if (
        sql.includes(
          "INSERT INTO"
        ) &&
        sql.includes(
          "public.paisarule_owner_setup_invitations"
        )
      ) {
        assert.equal(params[0], id);
        assert.match(params[1], /^[0-9a-f]{64}$/);

        return {
          rows: invitationExists
            ? []
            : [{ registration_intent_id: id }]
        };
      }

      if (
        sql.includes("INSERT INTO") &&
        sql.includes(
          "public.paisarule_owner_welcome_outbox"
        )
      ) {
        if (outboxThrows) {
          throw new Error("MOCK_OUTBOX_INSERT_FAILURE");
        }

        capturedEnvelope = JSON.parse(params[1]);

        return {
          rows: outboxFails
            ? []
            : [{ registration_intent_id: id }]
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
      encryptionKey: key,
      keyId: "testkey1",
      isolationGuard: async () => {
        calls.push("ISOLATION_GUARD");
      },
      loadApprovedProfile: async () => {
        calls.push("PROFILE_LOADED");

        return {
          approvalStatus:
            approved ? "APPROVED" : "PENDING",
          email: "owner@gmail.com"
        };
      }
    },

    calls,

    getEnvelope() {
      return capturedEnvelope;
    }
  };
}

test("invitation and encrypted outbox commit together", async () => {
  const x = fixture();

  const result =
    await createAtomicWelcomeInvitation(x.args);

  assert.equal(result.success, true);
  assert.equal(
    result.status,
    "INVITATION_AND_OUTBOX_COMMITTED"
  );

  assert.ok(x.calls.includes("COMMIT"));

  const invitationIndex = x.calls.findIndex(
    sql => sql.includes(
      "INSERT INTO"
    ) && sql.includes(
      "public.paisarule_owner_setup_invitations"
    )
  );

  const outboxIndex = x.calls.findIndex(
    sql => sql.includes(
      "INSERT INTO"
    ) && sql.includes(
      "public.paisarule_owner_welcome_outbox"
    )
  );

  const commitIndex = x.calls.indexOf("COMMIT");

  assert.ok(invitationIndex >= 0);
  assert.ok(outboxIndex > invitationIndex);
  assert.ok(commitIndex > outboxIndex);

  assert.equal(result.setupUrl, undefined);
});

test("encrypted payload survives simulated process handoff", async () => {
  const x = fixture();

  await createAtomicWelcomeInvitation(x.args);

  const storedJson = JSON.stringify(x.getEnvelope());
  const restoredEnvelope = JSON.parse(storedJson);

  const payload = decryptWelcomePayload({
    key: x.args.encryptionKey,
    registrationIntentId: id,
    envelope: restoredEnvelope,
    expectedKeyId: "testkey1",
    now: new Date("2029-01-01T01:00:00.000Z")
  });

  assert.equal(payload.recipientEmail, "owner@gmail.com");
  assert.match(payload.setupUrl, /^https:\/\//);
  assert.ok(!storedJson.includes(payload.setupUrl));
});

test("outbox insert failure rolls back invitation", async () => {
  const x = fixture({ outboxFails: true });

  await assert.rejects(
    createAtomicWelcomeInvitation(x.args),
    /ATOMIC_INVITATION_OUTBOX_FAILED_OR_UNCONFIRMED/
  );

  assert.ok(x.calls.includes("ROLLBACK"));
  assert.ok(!x.calls.includes("COMMIT"));
});

test("SQL exception rolls back both writes", async () => {
  const x = fixture({ outboxThrows: true });

  await assert.rejects(
    createAtomicWelcomeInvitation(x.args),
    /ATOMIC_INVITATION_OUTBOX_FAILED_OR_UNCONFIRMED/
  );

  assert.ok(x.calls.includes("ROLLBACK"));
  assert.ok(!x.calls.includes("COMMIT"));
});

test("existing invitation prevents duplicate issuance", async () => {
  const x = fixture({ invitationExists: true });

  const result =
    await createAtomicWelcomeInvitation(x.args);

  assert.equal(
    result.status,
    "INVITATION_ALREADY_EXISTS"
  );

  assert.ok(x.calls.includes("ROLLBACK"));
  assert.ok(!x.calls.includes("COMMIT"));
});

test("pending registration cannot issue invitation", async () => {
  const x = fixture({ approved: false });

  const result =
    await createAtomicWelcomeInvitation(x.args);

  assert.equal(result.status, "APPROVAL_NOT_CONFIRMED");
  assert.ok(!x.calls.includes("COMMIT"));
});

test("activated owner cannot issue invitation", async () => {
  const x = fixture({ activated: true });

  const result =
    await createAtomicWelcomeInvitation(x.args);

  assert.equal(result.status, "OWNER_ALREADY_ACTIVATED");
  assert.ok(!x.calls.includes("COMMIT"));
});

test("unauthorized caller never opens DB connection", async () => {
  const x = fixture();

  const result =
    await createAtomicWelcomeInvitation({
      ...x.args,
      authorized: false
    });

  assert.equal(result.status, "UNAUTHORIZED");
  assert.deepEqual(x.calls, []);
});

test("invalid encryption key fails closed", async () => {
  const x = fixture();

  await assert.rejects(
    createAtomicWelcomeInvitation({
      ...x.args,
      encryptionKey: Buffer.alloc(16)
    }),
    /ATOMIC_OUTBOX_DEPENDENCIES_INVALID/
  );
});

test("isolation guard runs before protected queries", async () => {
  const x = fixture();

  await createAtomicWelcomeInvitation(x.args);

  assert.equal(x.calls[0], "BEGIN");
  assert.equal(x.calls[1], "ISOLATION_GUARD");
});

test("profile source must be trusted", async () => {
  const x = fixture();

  await assert.rejects(
    createAtomicWelcomeInvitation({
      ...x.args,
      loadApprovedProfile: async () => ({
        approvalStatus: "APPROVED",
        email: "not-a-gmail-address"
      })
    }),
    /ATOMIC_INVITATION_OUTBOX_FAILED_OR_UNCONFIRMED/
  );

  assert.ok(x.calls.includes("ROLLBACK"));
});