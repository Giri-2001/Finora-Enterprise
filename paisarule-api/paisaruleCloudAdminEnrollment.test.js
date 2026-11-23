"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createCloudAdminEnrollment
} = require("./paisaruleCloudAdminEnrollment");

const TEST_PIN = "1234567890";

function harness(options = {}) {
  const state = {
    queries: [],
    connected: 0,
    released: 0,
    committed: false,
    rolledBack: false,
    adminEnabled: null,
    salt: null,
    hash: null
  };

  const pool = {
    connect: async () => {
      state.connected++;

      return {
        query: async (sql, params) => {
          state.queries.push(sql);

          if (sql === "BEGIN") {
            return { rowCount: 0 };
          }

          if (sql === "ROLLBACK") {
            state.rolledBack = true;
            return { rowCount: 0 };
          }

          if (sql === "COMMIT") {
            state.committed = true;
            return { rowCount: 0 };
          }

          if (sql.includes(
            "INSERT INTO paisarule_admin.admins"
          )) {
            if (options.existingAdmin) {
              return { rowCount: 0, rows: [] };
            }

            assert.match(sql, /'MASTER_ADMIN', FALSE/);

            state.adminEnabled = false;

            return {
              rowCount: 1,
              rows: [{ admin_id: params[0] }]
            };
          }

          if (sql.includes(
            "INSERT INTO paisarule_admin.pin_credentials"
          )) {
            if (options.pinInsertFailure) {
              throw new Error("TEST_PIN_INSERT_FAILURE");
            }

            state.salt = params[1];
            state.hash = params[2];

            return {
              rowCount: 1,
              rows: [{ admin_id: params[0] }]
            };
          }

          throw new Error("UNEXPECTED_TEST_SQL");
        },

        release: () => {
          state.released++;
        }
      };
    }
  };

  const authorizeBootstrap = async () => {
    if (options.denied) {
      return null;
    }

    return {
      authorized: true,
      role: "MASTER_ADMIN",
      adminId: "paisarule-master"
    };
  };

  return {
    state,
    service: createCloudAdminEnrollment(
      pool,
      { authorizeBootstrap }
    )
  };
}

test("trusted bootstrap authority is mandatory", () => {
  assert.throws(() =>
    createCloudAdminEnrollment({
      connect: async () => {}
    })
  );
});

test("invalid PIN rejected before database", async () => {
  const h = harness();

  const result = await h.service.enroll({
    pin: "1234"
  });

  assert.equal(result.success, false);
  assert.equal(h.state.connected, 0);
});

test("unverified identity cannot enroll", async () => {
  const h = harness({ denied: true });

  const result = await h.service.enroll({
    pin: TEST_PIN
  });

  assert.equal(result.success, false);
  assert.equal(h.state.connected, 0);
});

test("Admin identity comes from trusted authority", async () => {
  const h = harness();

  const result = await h.service.enroll({
    pin: TEST_PIN,
    adminId: "attacker",
    authorized: true
  });

  assert.equal(result.success, true);
  assert.equal(result.adminId, "paisarule-master");
});

test("enrollment stores salted hash only", async () => {
  const h = harness();

  const result = await h.service.enroll({
    pin: TEST_PIN
  });

  assert.equal(result.success, true);
  assert.equal(h.state.committed, true);
  assert.equal(h.state.adminEnabled, false);
  assert.equal(h.state.salt.length, 32);
  assert.equal(h.state.hash.length, 64);
  assert.notEqual(h.state.hash, TEST_PIN);
  assert.equal(h.state.released, 1);
});

test("existing Admin cannot be overwritten", async () => {
  const h = harness({ existingAdmin: true });

  const result = await h.service.enroll({
    pin: TEST_PIN
  });

  assert.equal(result.success, false);
  assert.equal(h.state.rolledBack, true);
  assert.equal(h.state.committed, false);
});

test("PIN insert failure rolls back Admin insert", async () => {
  const h = harness({
    pinInsertFailure: true
  });

  const result = await h.service.enroll({
    pin: TEST_PIN
  });

  assert.equal(result.success, false);
  assert.equal(h.state.rolledBack, true);
  assert.equal(h.state.committed, false);
  assert.equal(h.state.released, 1);
});

test("successful enrollment still requires activation", async () => {
  const h = harness();

  const result = await h.service.enroll({
    pin: TEST_PIN
  });

  assert.equal(result.success, true);
  assert.equal(result.enabled, false);
  assert.equal(result.activationRequired, true);
});