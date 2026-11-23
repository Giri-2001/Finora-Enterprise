"use strict";

const assert = require("node:assert/strict");

const TARGET = "paisarule_d515_http_disposable";

function assertTarget(value) {
  assert.equal(typeof value, "string");

  const u = new URL(value);

  assert.equal(u.protocol, "postgresql:");
  assert.equal(u.hostname, "127.0.0.1");
  assert.equal(u.port, "55442");
  assert.equal(u.pathname, "/" + TARGET);
  assert.equal(u.username, "paisarule_d515_test_runner");
  assert.ok(u.password.length > 0);
  assert.equal(u.search, "");
  assert.equal(u.hash, "");

  return true;
}

function createProtectedPool({
  connectionString,
  PoolClass,
  fixture
}) {
  // Validate BEFORE constructing a PostgreSQL driver.
  assertTarget(connectionString);
  assert.equal(typeof PoolClass, "function");
  assert.equal(typeof fixture, "function");

  const driver = new PoolClass({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 5000,
    query_timeout: 10000,
    ssl: false,
    options: "-c default_transaction_read_only=on"
  });

  let closed = false;

  return {
    on(name, callback) {
      if (typeof driver.on === "function") {
        driver.on(name, callback);
      }
      return this;
    },

    async query() {
      throw new Error("R127_DIRECT_POOL_QUERY_FORBIDDEN");
    },

    async connect() {
      assert.equal(closed, false);

      const real = await driver.connect();
      let active = false;
      let released = false;

      // A fresh connection initially defaults to read-only.
      const identity = await real.query(`
        SELECT
          current_database() AS db,
          host(inet_server_addr()) AS host,
          inet_server_port() AS port,
          current_setting('server_version_num')::integer AS version,
          current_setting('transaction_read_only') AS readonly
      `).catch(error => {
        real.release(true);
        throw error;
      });

      try {
        const row = identity.rows[0];

        assert.equal(row.db, TARGET);
        assert.equal(row.host, "127.0.0.1");
        assert.equal(Number(row.port), 55442);
        assert.ok(Number(row.version) >= 180000);
        assert.equal(row.readonly, "on");
      } catch (error) {
        real.release(true);
        throw error;
      }

      // Only this connection may temporarily enable writes,
      // and only within the disposable test harness.
      // Transaction completion is always forced to ROLLBACK.
      return {
        async query(sql, params) {
          assert.equal(released, false);
          assert.equal(typeof sql, "string");

          const command = sql.trim().toUpperCase();

          if (command === "BEGIN") {
            assert.equal(active, false);

            // Enable writes for synthetic fixture and
            // registration SQL on this disposable connection.
            try {
              await real.query("BEGIN READ WRITE");
              active = true;
            } catch (error) {
              released = true;
              real.release(true);
              throw error;
            }

            try {
              // Never expose the underlying real client
              // to synthetic fixture code.
              const fixtureClient = Object.freeze({
                async query(sql, params) {
                  assert.equal(typeof sql, "string");

                  const allowed =
                    /^\s*(?:INSERT\s+INTO\s+public\.(?:paisarule_registration_intents|paisarule_otp_request_events|paisarule_registration_otp)\b|WITH\s+timeline\s+AS\s*\()/i;

                  if (
                    !allowed.test(sql) ||
                    /;|--|\/\*|\*\//.test(sql) ||
                    /\b(COMMIT|ROLLBACK|ABORT|SAVEPOINT|PREPARE\s+TRANSACTION|SET\s+TRANSACTION)\b/i.test(sql)
                  ) {
                    throw new Error(
                      "R130_FIXTURE_SQL_FORBIDDEN"
                    );
                  }

                  return real.query(sql, params);
                }
              });

              await fixture(fixtureClient);
            } catch (error) {
              try {
                await real.query("ROLLBACK");
                active = false;
              } catch (_) {
                // Keep active=true so release destroys it.
              }
              throw error;
            }

            return { rows: [], rowCount: null };
          }

          if (command === "COMMIT") {
            assert.equal(active, true);

            try {
              await real.query("ROLLBACK");
              active = false;
            } catch (_) {
              throw new Error("R127_ROLLBACK_UNCONFIRMED");
            }

            throw new Error("R127_COMMIT_FORCIBLY_BLOCKED");
          }

          if (command === "ROLLBACK") {
            // Coordinator may issue a second rollback after
            // COMMIT was intercepted and already rolled back.
            if (!active) {
              return { rows: [], rowCount: null };
            }

            try {
              const result = await real.query("ROLLBACK");
              active = false;
              return result;
            } catch (_) {
              throw new Error("R127_ROLLBACK_UNCONFIRMED");
            }
          }

          assert.equal(active, true);

          // Never permit an alternate transaction-ending
          // command through the general SQL path.
          if (/\b(COMMIT|END|PREPARE\s+TRANSACTION|SET\s+TRANSACTION|ROLLBACK|ABORT|SAVEPOINT|RELEASE\s+SAVEPOINT)\b/i.test(sql)) {
            throw new Error("R127_TRANSACTION_CONTROL_FORBIDDEN");
          }

          return real.query(sql, params);
        },

        release() {
          assert.equal(released, false);
          released = true;
          real.release(true);
        }
      };
    },

    async end() {
      closed = true;
      return driver.end();
    }
  };
}

module.exports = Object.freeze({
  assertTarget,
  createProtectedPool
});