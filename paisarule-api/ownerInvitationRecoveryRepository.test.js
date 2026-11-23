"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  recoverApprovedOwnerInvitation
} = require("./ownerInvitationRecoveryRepository");

const id =
  "123e4567-e89b-42d3-a456-426614174000";

const oldHash = "a".repeat(64);

function setup({
  status = "DELIVERY_FAILED",
  approved = true,
  consumed = false,
  revoked = false,
  activated = false,
  changed = false,
  updateFails = false,
  outboxExists = false,
  outboxQueryFails = false
} = {}) {
  const statements = [];

  const client = {
    async query(sql) {
      statements.push(sql);

      if (sql === "BEGIN" ||
          sql === "COMMIT" ||
          sql === "ROLLBACK") {
        return { rows: [] };
      }

      if (sql.includes("FOR UPDATE OF i, a")) {
        return {
          rows: [{
            registration_intent_id: id,
            token_hash:
              changed ? "b".repeat(64) : oldHash,
            delivery_status: status,
            consumed_at:
              consumed ? new Date() : null,
            revoked_at:
              revoked ? new Date() : null,
            approval_status:
              approved ? "APPROVED" : "PENDING"
          }]
        };
      }

      if (
        sql.includes(
          "FROM public.paisarule_owner_welcome_outbox"
        )
      ) {
        if (outboxQueryFails) {
          throw new Error("MOCK_OUTBOX_QUERY_FAILURE");
        }

        assert.match(sql, /FOR UPDATE/);

        return {
          rows: outboxExists
            ? [{ registration_intent_id: id }]
            : []
        };
      }

      if (
        sql.includes(
          "FROM public.paisarule_owner_credentials"
        ) &&
        sql.includes("LIMIT 1")
      ) {
        return {
          rows: activated ? [{ exists: 1 }] : []
        };
      }

      if (
        sql.includes(
          "UPDATE public.paisarule_owner_setup_invitations"
        )
      ) {
        assert.match(sql, /AND token_hash = \$3/);
        assert.match(sql, /delivery_status IN/);
        assert.match(sql, /NOT EXISTS/);

        return {
          rows: updateFails
            ? []
            : [{ registration_intent_id: id }]
        };
      }

      throw new Error("UNEXPECTED_SQL");
    },

    release() {
      statements.push("RELEASE");
    }
  };

  return {
    pool: {
      async connect() {
        return client;
      }
    },
    statements
  };
}

function input(x, overrides = {}) {
  return {
    pool: x.pool,
    authorized: true,
    operatorConfirmed: true,
    registrationIntentId: id,
    expectedTokenHash: oldHash,

    // Mocked only for tests. Production uses the
    // existing isolated-database identity guard.
    isolationGuard: async () => {},

    ...overrides
  };
}

test("authorized failed delivery reissues once", async () => {
  const x = setup();
  const result =
    await recoverApprovedOwnerInvitation(input(x));

  assert.equal(result.success, true);
  assert.equal(result.status, "INVITATION_REISSUED");
  assert.match(result.setupUrl, /^https:\/\//);
  assert.ok(x.statements.includes("COMMIT"));
  assert.ok(x.statements.includes("RELEASE"));
});

test("unauthorized recovery never connects", async () => {
  const x = setup();

  const result =
    await recoverApprovedOwnerInvitation(input(x, {
      authorized: false
    }));

  assert.equal(result.status, "RECOVERY_NOT_AUTHORIZED");
  assert.equal(x.statements.length, 0);
});

test("operator confirmation is mandatory", async () => {
  const x = setup();

  const result =
    await recoverApprovedOwnerInvitation(input(x, {
      operatorConfirmed: false
    }));

  assert.equal(result.status, "RECOVERY_NOT_AUTHORIZED");
});

test("pending approval cannot rotate invitation", async () => {
  const x = setup({ approved: false });
  const result =
    await recoverApprovedOwnerInvitation(input(x));

  assert.equal(result.status, "INVITATION_NOT_ELIGIBLE");
  assert.ok(x.statements.includes("ROLLBACK"));
});

test("SENDING requires reconciliation", async () => {
  const x = setup({ status: "SENDING" });
  const result =
    await recoverApprovedOwnerInvitation(input(x));

  assert.equal(
    result.status,
    "DELIVERY_RECONCILIATION_REQUIRED"
  );
});

test("uncertain delivery cannot rotate", async () => {
  const x = setup({
    status: "DELIVERY_UNCERTAIN"
  });

  const result =
    await recoverApprovedOwnerInvitation(input(x));

  assert.equal(
    result.status,
    "DELIVERY_RECONCILIATION_REQUIRED"
  );
});

test("provider accepted delivery cannot rotate", async () => {
  const x = setup({
    status: "PROVIDER_ACCEPTED"
  });

  const result =
    await recoverApprovedOwnerInvitation(input(x));

  assert.equal(
    result.status,
    "DELIVERY_RECONCILIATION_REQUIRED"
  );
});

test("consumed invitation cannot rotate", async () => {
  const x = setup({ consumed: true });
  const result =
    await recoverApprovedOwnerInvitation(input(x));

  assert.equal(result.status, "INVITATION_NOT_ELIGIBLE");
});

test("revoked invitation cannot rotate", async () => {
  const x = setup({ revoked: true });
  const result =
    await recoverApprovedOwnerInvitation(input(x));

  assert.equal(result.status, "INVITATION_NOT_ELIGIBLE");
});

test("activated owner cannot receive new setup token", async () => {
  const x = setup({ activated: true });
  const result =
    await recoverApprovedOwnerInvitation(input(x));

  assert.equal(result.status, "OWNER_ALREADY_ACTIVATED");
});

test("stale token hash prevents second rotation", async () => {
  const x = setup({ changed: true });
  const result =
    await recoverApprovedOwnerInvitation(input(x));

  assert.equal(result.status, "INVITATION_CHANGED");
});

test("unconfirmed update rolls back", async () => {
  const x = setup({ updateFails: true });
  const result =
    await recoverApprovedOwnerInvitation(input(x));

  assert.equal(
    result.status,
    "RECOVERY_UPDATE_NOT_CONFIRMED"
  );
  assert.ok(x.statements.includes("ROLLBACK"));
  assert.ok(!x.statements.includes("COMMIT"));
});

test("invalid token hash fails closed", async () => {
  const x = setup();

  const result =
    await recoverApprovedOwnerInvitation(input(x, {
      expectedTokenHash: "invalid"
    }));

  assert.equal(result.status, "INVALID_RECOVERY_REQUEST");
});

test("existing encrypted outbox blocks legacy rotation", async () => {
  const x = setup({ outboxExists: true });

  const result =
    await recoverApprovedOwnerInvitation(input(x));

  assert.equal(
    result.status,
    "ATOMIC_OUTBOX_RECOVERY_REQUIRED"
  );

  assert.ok(x.statements.includes("ROLLBACK"));
  assert.ok(!x.statements.includes("COMMIT"));

  assert.ok(
    !x.statements.some(sql =>
      sql.includes(
        "UPDATE public.paisarule_owner_setup_invitations"
      )
    )
  );
});

test("outbox query failure rolls back safely", async () => {
  const x = setup({ outboxQueryFails: true });

  await assert.rejects(
    recoverApprovedOwnerInvitation(input(x)),
    /INVITATION_RECOVERY_FAILED_OR_UNCONFIRMED/
  );

  assert.ok(x.statements.includes("ROLLBACK"));
  assert.ok(!x.statements.includes("COMMIT"));
});

test("outbox guard executes before token rotation", async () => {
  const x = setup();

  const result =
    await recoverApprovedOwnerInvitation(input(x));

  assert.equal(result.status, "INVITATION_REISSUED");

  const guardIndex = x.statements.findIndex(sql =>
    sql.includes(
      "FROM public.paisarule_owner_welcome_outbox"
    )
  );

  const updateIndex = x.statements.findIndex(sql =>
    sql.includes(
      "UPDATE public.paisarule_owner_setup_invitations"
    )
  );

  assert.ok(guardIndex >= 0);
  assert.ok(updateIndex > guardIndex);
});