"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");

const {
  createCloudAdminRepository
} = require("./paisaruleCloudAdminRepository");

const token = "a".repeat(64);
const sessionId =
  "123e4567-e89b-42d3-a456-426614174000";

const record = () => ({
  adminId: "master-admin",
  sessionId,
  tokenHash: "b".repeat(64),
  role: "MASTER_ADMIN",
  stepUpVerified: true,
  expiresAt: new Date(
    Date.now() + 30 * 60 * 1000
  ).toISOString()
});

test("missing DB pool rejected", () => {
  assert.throws(
    () => createCloudAdminRepository(null)
  );
});

test("invalid session never writes", async () => {
  let calls = 0;

  const repo = createCloudAdminRepository({
    query: async () => {
      calls++;
      return { rowCount: 1 };
    }
  });

  const invalid = record();
  invalid.role = "OWNER";

  assert.equal(await repo.createSession(invalid), false);
  assert.equal(calls, 0);
});

test("active Admin session persisted", async () => {
  let sql = "";
  let params = [];

  const repo = createCloudAdminRepository({
    query: async (statement, values) => {
      sql = statement;
      params = values;
      return { rowCount: 1 };
    }
  });

  assert.equal(await repo.createSession(record()), true);
  assert.match(sql, /INSERT INTO paisarule_admin.sessions/);
  assert.match(sql, /a.enabled = TRUE/);
  assert.equal(params[2], "b".repeat(64));
});

test("token verification uses SHA256 digest", async () => {
  let params = [];

  const repo = createCloudAdminRepository({
    query: async (_statement, values) => {
      params = values;

      return {
        rowCount: 1,
        rows: [{
          session_id: sessionId,
          admin_id: "master-admin",
          step_up_verified: true
        }]
      };
    }
  });

  const result = await repo.verifySession(token);

  assert.equal(result.active, true);
  assert.equal(result.role, "MASTER_ADMIN");

  assert.equal(
    params[0],
    createHash("sha256").update(token).digest("hex")
  );
});

test("invalid token rejected without SQL", async () => {
  let calls = 0;

  const repo = createCloudAdminRepository({
    query: async () => {
      calls++;
      return { rowCount: 1 };
    }
  });

  assert.equal(await repo.verifySession("bad"), null);
  assert.equal(calls, 0);
});

test("revoked or expired session cannot verify", async () => {
  const repo = createCloudAdminRepository({
    query: async (statement) => {
      assert.match(statement, /revoked_at IS NULL/);
      assert.match(statement, /expires_at > NOW\(\)/);

      return { rowCount: 0, rows: [] };
    }
  });

  assert.equal(await repo.verifySession(token), null);
});

test("disconnect performs server-side revocation", async () => {
  let sql = "";
  let params = [];

  const repo = createCloudAdminRepository({
    query: async (statement, values) => {
      sql = statement;
      params = values;
      return { rowCount: 1 };
    }
  });

  assert.equal(
    await repo.revokeSession({
      tokenHash: "b".repeat(64)
    }),
    true
  );

  assert.match(sql, /SET revoked_at = NOW\(\)/);
  assert.equal(params[0], "b".repeat(64));
});

test("DB exception fails closed", async () => {
  const repo = createCloudAdminRepository({
    query: async () => {
      throw new Error("TEST_DATABASE_UNAVAILABLE");
    }
  });

  assert.equal(await repo.createSession(record()), false);
  assert.equal(await repo.verifySession(token), null);

  assert.equal(
    await repo.revokeSession({
      tokenHash: "b".repeat(64)
    }),
    false
  );
});