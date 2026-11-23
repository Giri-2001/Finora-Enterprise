"use strict";

// PAISARULE_C_ADMIN_R15
// Integration tests: real atomic login logic, fake PostgreSQL.
// No production database connection.

const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");

const {
  createCloudAdminLoginService
} = require("./paisaruleCloudAdminLoginService");

const PIN = "1234567890";
const PROOF = "a".repeat(64);

function harness(options = {}) {
  const state = {
    statements: [],
    pinChecks: 0,
    connects: 0,
    releases: 0,
    proofPending: false,
    proofCommitted: false,
    sessionsCommitted: 0,
    storedHash: null,
    revokedHash: null
  };

  const pool = {
    query: async () => {
      throw new Error("UNEXPECTED_POOL_QUERY");
    },

    connect: async () => {
      state.connects++;

      return {
        query: async (sql, params) => {
          state.statements.push(sql);

          if (sql === "BEGIN") {
            return { rowCount: 0 };
          }

          if (sql === "ROLLBACK") {
            state.proofPending = false;
            return { rowCount: 0 };
          }

          if (sql === "COMMIT") {
            if (options.commitFail) {
              throw new Error("TEST_COMMIT_FAILURE");
            }

            state.proofCommitted = true;
            state.sessionsCommitted++;
            return { rowCount: 0 };
          }

          if (sql.includes(
            "UPDATE paisarule_admin.identity_proofs"
          )) {
            if (
              options.proofUsed ||
              state.proofCommitted
            ) {
              return { rowCount: 0, rows: [] };
            }

            state.proofPending = true;

            return {
              rowCount: 1,
              rows: [{ admin_id: "master-admin" }]
            };
          }

          if (sql.includes(
            "INSERT INTO paisarule_admin.sessions"
          )) {
            if (options.insertFail) {
              throw new Error("TEST_INSERT_FAILURE");
            }

            if (!state.proofPending) {
              throw new Error("PROOF_NOT_CONSUMED");
            }

            state.storedHash = params[2];

            return {
              rowCount: 1,
              rows: [{
                session_id: params[0],
                expires_at: new Date(
                  Date.now() + 1800000
                ).toISOString()
              }]
            };
          }

          throw new Error("UNEXPECTED_TRANSACTION_SQL");
        },

        release: () => {
          state.releases++;
        }
      };
    }
  };

  const sessions = {
    createSession: async () => {
      throw new Error("OLD_NON_ATOMIC_PATH_USED");
    },

    verifySession: async () => {
      if (options.active === false) {
        return null;
      }

      return {
        role: "MASTER_ADMIN",
        adminId: "master-admin",
        sessionId: "session-test",
        active: true,
        stepUpVerified: true
      };
    },

    revokeSession: async input => {
      state.revokedHash = input.tokenHash;
      return options.revokeFail !== true;
    }
  };

  const pins = {
    verifyPinRateLimited: async () => {
      state.pinChecks++;
      return options.invalidPin !== true;
    }
  };

  const mfa = {
    validateIdentityProof: async () => {
      if (options.invalidIdentity) {
        return null;
      }

      return {
        role: "MASTER_ADMIN",
        adminId: "master-admin"
      };
    },

    consumeIdentityProof: async () => {
      throw new Error("OLD_NON_ATOMIC_CONSUME_USED");
    }
  };

  return {
    state,
    service: createCloudAdminLoginService(
      pool,
      { sessions, pins, mfa }
    )
  };
}

function credentials() {
  return {
    pin: PIN,
    identityProof: PROOF
  };
}

test("PIN alone cannot create session", async () => {
  const h = harness();

  const result = await h.service.login({ pin: PIN });

  assert.equal(result.success, false);
  assert.equal(h.state.connects, 0);
});

test("invalid MFA identity denies login", async () => {
  const h = harness({ invalidIdentity: true });

  const result = await h.service.login(credentials());

  assert.equal(result.success, false);
  assert.equal(h.state.pinChecks, 0);
  assert.equal(h.state.connects, 0);
});

test("incorrect PIN denies Cloud session", async () => {
  const h = harness({ invalidPin: true });

  const result = await h.service.login(credentials());

  assert.equal(result.success, false);
  assert.equal(h.state.connects, 0);
});

test("valid identity and PIN commit atomically", async () => {
  const h = harness();

  const result = await h.service.login(credentials());

  assert.equal(result.success, true);
  assert.equal(result.token.length, 64);
  assert.equal(h.state.proofCommitted, true);
  assert.equal(h.state.sessionsCommitted, 1);
  assert.equal(h.state.releases, 1);

  const digest = createHash("sha256")
    .update(result.token)
    .digest("hex");

  assert.equal(h.state.storedHash, digest);
  assert.ok(h.state.statements.includes("COMMIT"));
});

test("session insert failure rolls back MFA proof", async () => {
  const h = harness({ insertFail: true });

  const result = await h.service.login(credentials());

  assert.equal(result.success, false);
  assert.equal(result.token, undefined);
  assert.equal(h.state.proofPending, false);
  assert.equal(h.state.proofCommitted, false);
  assert.ok(h.state.statements.includes("ROLLBACK"));
});

test("used MFA proof cannot create session", async () => {
  const h = harness({ proofUsed: true });

  const result = await h.service.login(credentials());

  assert.equal(result.success, false);
  assert.equal(h.state.sessionsCommitted, 0);
});

test("failed COMMIT cannot return token", async () => {
  const h = harness({ commitFail: true });

  const result = await h.service.login(credentials());

  assert.equal(result.success, false);
  assert.equal(result.token, undefined);
});

test("Cloud session verification is server-backed", async () => {
  const h = harness({ active: false });

  const result = await h.service.verifySession(
    "b".repeat(64)
  );

  assert.equal(result, null);
});

test("Disconnect revokes hashed Cloud session", async () => {
  const h = harness();

  const login = await h.service.login(credentials());
  assert.equal(login.success, true);

  const result = await h.service.disconnect(login.token);

  assert.equal(result.success, true);

  const digest = createHash("sha256")
    .update(login.token)
    .digest("hex");

  assert.equal(h.state.revokedHash, digest);
});

test("failed revocation cannot report success", async () => {
  const h = harness({ revokeFail: true });

  const login = await h.service.login(credentials());
  const result = await h.service.disconnect(login.token);

  assert.equal(result.success, false);
});

test("invalid session token cannot disconnect", async () => {
  const h = harness();

  const result = await h.service.disconnect("invalid");

  assert.equal(result.success, false);
  assert.equal(h.state.revokedHash, null);
});