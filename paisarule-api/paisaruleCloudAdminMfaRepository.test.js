"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");

const {
  createCloudAdminMfaRepository
} = require("./paisaruleCloudAdminMfaRepository");

const proof = "a".repeat(64);
const expectedDigest = createHash("sha256")
  .update(proof)
  .digest("hex");

function makePool(options = {}) {
  const state = {
    queries: 0,
    consumed: false,
    params: [],
    statements: []
  };

  return {
    state,
    query: async (sql, params) => {
      state.queries++;
      state.params = params;
      state.statements.push(sql);

      if (options.dbFailure) {
        throw new Error("TEST_DB_FAILURE");
      }

      if (sql.includes("SELECT")) {
        if (options.missing || state.consumed) {
          return { rowCount: 0, rows: [] };
        }

        return {
          rowCount: 1,
          rows: [{ admin_id: "master-admin" }]
        };
      }

      if (sql.includes("UPDATE")) {
        if (
          state.consumed ||
          options.expired ||
          params[1] !== "master-admin"
        ) {
          return { rowCount: 0, rows: [] };
        }

        state.consumed = true;

        return {
          rowCount: 1,
          rows: [{ admin_id: "master-admin" }]
        };
      }

      throw new Error("UNEXPECTED_TEST_QUERY");
    }
  };
}

test("missing database rejected", () => {
  assert.throws(() => createCloudAdminMfaRepository(null));
});

test("invalid proof denied without SQL", async () => {
  const pool = makePool();
  const repo = createCloudAdminMfaRepository(pool);

  assert.equal(
    await repo.validateIdentityProof("short"),
    null
  );

  assert.equal(pool.state.queries, 0);
});

test("verified proof resolves Master Admin identity", async () => {
  const pool = makePool();
  const repo = createCloudAdminMfaRepository(pool);

  const result = await repo.validateIdentityProof(proof);

  assert.deepEqual(result, {
    role: "MASTER_ADMIN",
    adminId: "master-admin"
  });

  assert.equal(pool.state.params[0], expectedDigest);

  assert.ok(
    pool.state.statements[0].includes(
      "a.role = 'MASTER_ADMIN'"
    )
  );
});

test("missing proof cannot verify", async () => {
  const pool = makePool({ missing: true });
  const repo = createCloudAdminMfaRepository(pool);

  assert.equal(
    await repo.validateIdentityProof(proof),
    null
  );
});

test("proof can be consumed only once", async () => {
  const pool = makePool();
  const repo = createCloudAdminMfaRepository(pool);

  const input = {
    proof,
    adminId: "master-admin"
  };

  assert.equal(await repo.consumeIdentityProof(input), true);
  assert.equal(await repo.consumeIdentityProof(input), false);
  assert.equal(await repo.validateIdentityProof(proof), null);

  assert.equal(pool.state.params[0], expectedDigest);
});

test("wrong Admin cannot consume proof", async () => {
  const pool = makePool();
  const repo = createCloudAdminMfaRepository(pool);

  assert.equal(await repo.consumeIdentityProof({
    proof,
    adminId: "other-admin"
  }), false);

  assert.equal(pool.state.consumed, false);
});

test("expired proof cannot be consumed", async () => {
  const pool = makePool({ expired: true });
  const repo = createCloudAdminMfaRepository(pool);

  assert.equal(await repo.consumeIdentityProof({
    proof,
    adminId: "master-admin"
  }), false);
});

test("database failures deny identity", async () => {
  const pool = makePool({ dbFailure: true });
  const repo = createCloudAdminMfaRepository(pool);

  assert.equal(
    await repo.validateIdentityProof(proof),
    null
  );

  assert.equal(await repo.consumeIdentityProof({
    proof,
    adminId: "master-admin"
  }), false);
});

test("plaintext proof never passed to SQL", async () => {
  const pool = makePool();
  const repo = createCloudAdminMfaRepository(pool);

  await repo.validateIdentityProof(proof);

  assert.equal(pool.state.params[0], expectedDigest);
  assert.notEqual(pool.state.params[0], proof);
});

test("consume uses conditional atomic update", async () => {
  const pool = makePool();
  const repo = createCloudAdminMfaRepository(pool);

  await repo.consumeIdentityProof({
    proof,
    adminId: "master-admin"
  });

  const sql = pool.state.statements[0];

  assert.match(sql, /UPDATE paisarule_admin.identity_proofs/);
  assert.match(sql, /consumed_at IS NULL/);
  assert.match(sql, /expires_at > NOW/);
  assert.match(sql, /RETURNING p.admin_id/);
});