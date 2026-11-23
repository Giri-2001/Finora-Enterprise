"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createAtomicCloudAdminLogin
} = require("./paisaruleCloudAdminAtomicLogin");

const pin = "1234567890"; // Synthetic test PIN.
const proof = "a".repeat(64);

function harness(options = {}) {
  const state = {
    statements: [],
    proofConsumed: false,
    pendingProof: false,
    committedSessions: 0,
    releases: 0,
    pinChecks: 0,
    connects: 0
  };

  const pool = {
    connect: async () => {
      state.connects++;

      return {
        query: async (sql, values) => {
          state.statements.push(sql);

          if (sql === "BEGIN") {
            if (options.beginFail) {
              throw new Error("BEGIN_FAILED");
            }

            return { rowCount: 0 };
          }

          if (sql === "ROLLBACK") {
            state.pendingProof = false;
            return { rowCount: 0 };
          }

          if (sql === "COMMIT") {
            if (options.commitFail) {
              throw new Error("COMMIT_FAILED");
            }

            state.proofConsumed = state.pendingProof;
            state.committedSessions++;
            return { rowCount: 0 };
          }

          if (sql.includes(
            "UPDATE paisarule_admin.identity_proofs"
          )) {
            if (
              options.usedProof ||
              state.proofConsumed ||
              state.pendingProof
            ) {
              return { rowCount: 0, rows: [] };
            }

            state.pendingProof = true;

            return {
              rowCount: 1,
              rows: [{ admin_id: "master-admin" }]
            };
          }

          if (sql.includes(
            "INSERT INTO paisarule_admin.sessions"
          )) {
            if (options.insertFail) {
              throw new Error("SESSION_INSERT_FAILED");
            }

            if (!state.pendingProof) {
              throw new Error("PROOF_NOT_CLAIMED");
            }

            assert.equal(values[1], "master-admin");

            return {
              rowCount: 1,
              rows: [{
                session_id: values[0],
                expires_at: new Date(
                  Date.now() + 1800000
                ).toISOString()
              }]
            };
          }

          throw new Error("UNEXPECTED_SQL");
        },
        release: () => {
          state.releases++;
        }
      };
    }
  };

  const adapters = {
    validateIdentityProof: async () => {
      if (options.invalidIdentity) {
        return null;
      }

      return {
        role: "MASTER_ADMIN",
        adminId: "master-admin"
      };
    },

    verifyPinRateLimited: async () => {
      state.pinChecks++;
      return options.invalidPin !== true;
    }
  };

  return {
    state,
    service: createAtomicCloudAdminLogin(
      pool, adapters
    )
  };
}

function credentials() {
  return { pin, identityProof: proof };
}

test("missing dependencies rejected", () => {
  assert.throws(() =>
    createAtomicCloudAdminLogin(null, {})
  );
});

test("PIN without MFA proof cannot login", async () => {
  const h = harness();
  const result = await h.service.login({ pin });

  assert.equal(result.success, false);
  assert.equal(h.state.connects, 0);
});

test("invalid Master Admin identity denies login", async () => {
  const h = harness({ invalidIdentity: true });

  const result = await h.service.login(credentials());

  assert.equal(result.success, false);
  assert.equal(h.state.pinChecks, 0);
  assert.equal(h.state.connects, 0);
});

test("incorrect PIN cannot consume proof", async () => {
  const h = harness({ invalidPin: true });

  const result = await h.service.login(credentials());

  assert.equal(result.success, false);
  assert.equal(h.state.connects, 0);
  assert.equal(h.state.proofConsumed, false);
});

test("valid login commits proof and session together", async () => {
  const h = harness();

  const result = await h.service.login(credentials());

  assert.equal(result.success, true);
  assert.equal(result.token.length, 64);
  assert.equal(h.state.proofConsumed, true);
  assert.equal(h.state.committedSessions, 1);
  assert.equal(h.state.releases, 1);
  assert.ok(h.state.statements.includes("COMMIT"));
  assert.equal(
    h.state.statements.includes("ROLLBACK"),
    false
  );
});

test("session insert failure rolls back proof", async () => {
  const h = harness({ insertFail: true });

  const result = await h.service.login(credentials());

  assert.equal(result.success, false);
  assert.equal(h.state.proofConsumed, false);
  assert.equal(h.state.pendingProof, false);
  assert.equal(h.state.committedSessions, 0);
  assert.ok(h.state.statements.includes("ROLLBACK"));
  assert.equal(h.state.releases, 1);
});

test("already consumed proof cannot create session", async () => {
  const h = harness({ usedProof: true });

  const result = await h.service.login(credentials());

  assert.equal(result.success, false);
  assert.equal(h.state.committedSessions, 0);
  assert.ok(h.state.statements.includes("ROLLBACK"));
});

test("BEGIN failure fails closed", async () => {
  const h = harness({ beginFail: true });

  const result = await h.service.login(credentials());

  assert.equal(result.success, false);
  assert.equal(
    h.state.statements.includes("ROLLBACK"),
    false
  );
  assert.equal(h.state.releases, 1);
});

test("database COMMIT failure does not expose token", async () => {
  const h = harness({ commitFail: true });

  const result = await h.service.login(credentials());

  assert.equal(result.success, false);
  assert.equal(result.token, undefined);
  assert.equal(h.state.proofConsumed, false);
  assert.ok(h.state.statements.includes("ROLLBACK"));
});