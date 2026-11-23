"use strict";

const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const { Client, Pool } = require("pg");

const {
  createProtectedPool
} = require("./registrationRealHttpProtectedPoolR127");

const FLAG = "PAISARULE_D515_R142_PRELOAD";
const DB = "paisarule_d515_http_disposable";
const ROLE = "paisarule_d515_test_runner";
const ROUTE = "/registration/automatic/submit";

if (process.env[FLAG] === "1") {
  const Module = require("node:module");
  const originalLoad = Module._load;

  class HttpProtectedPool {
    constructor(config) {
      this.inner = createProtectedPool({
        connectionString: config.connectionString,
        PoolClass: Pool,
        fixture: async () => {
          // Negative path: deliberately no OTP fixture.
          console.log("R142_FIXTURE_EMPTY");
        }
      });

      console.log("R142_REAL_PROTECTED_POOL_CONSTRUCTED");
    }

    on(name, callback) {
      this.inner.on(name, callback);
      return this;
    }

    async query() {
      return this.inner.query();
    }

    async connect() {
      const client = await this.inner.connect();

      console.log("R142_REAL_PG_CONNECTED");

      return {
        async query(sql, params) {
          const command = String(sql).trim().toUpperCase();

          if (command === "BEGIN") {
            console.log("R142_BEGIN_REQUESTED");
          } else if (command === "ROLLBACK") {
            console.log("R142_ROLLBACK_REQUESTED");
          } else if (command === "COMMIT") {
            console.log("R142_UNEXPECTED_COMMIT_ATTEMPT");
          } else {
            console.log("R142_REGISTRATION_SQL_REACHED");
          }

          return client.query(sql, params);
        },

        release() {
          client.release();
          console.log("R142_REAL_CLIENT_RELEASED");
        }
      };
    }

    async end() {
      return this.inner.end();
    }
  }

  Module._load = function(request, parent, isMain) {
    if (request === "pg") {
      return { Pool: HttpProtectedPool };
    }

    return originalLoad.apply(this, arguments);
  };
}

if (process.env[FLAG] !== "1") {
  const test = require("node:test");
  const http = require("node:http");
  const net = require("node:net");
  const path = require("node:path");
  const { spawn } = require("node:child_process");

  const password = process.env.PGPASSWORD;

  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function dbConfig() {
    assert.ok(password);

    return {
      host: "127.0.0.1",
      port: 55442,
      database: DB,
      user: ROLE,
      password,
      ssl: false,
      connectionTimeoutMillis: 5000,
      query_timeout: 10000,
      options: "-c default_transaction_read_only=on"
    };
  }

  async function verifyZeroRows() {
    const db = new Client(dbConfig());

    try {
      await db.connect();

      const identity = await db.query(`
        SELECT
          current_database() AS db,
          current_user AS role,
          host(inet_server_addr()) AS host,
          inet_server_port() AS port,
          current_setting('transaction_read_only') AS ro,
          (SELECT rolsuper
           FROM pg_catalog.pg_roles
           WHERE rolname = current_user) AS superuser
      `);

      const row = identity.rows[0];

      assert.equal(row.db, DB);
      assert.equal(row.role, ROLE);
      assert.equal(row.host, "127.0.0.1");
      assert.equal(Number(row.port), 55442);
      assert.equal(row.ro, "on");
      assert.equal(row.superuser, false);

      const tables = await db.query(`
        SELECT tablename
        FROM pg_catalog.pg_tables
        WHERE schemaname = 'public'
        ORDER BY tablename
      `);

      assert.equal(tables.rows.length, 13);

      for (const item of tables.rows) {
        assert.match(
          item.tablename,
          /^paisarule_[a-z0-9_]+$/
        );

        const result = await db.query(
          'SELECT count(*)::integer AS n FROM public."' +
          item.tablename + '"'
        );

        assert.equal(
          result.rows[0].n,
          0,
          "PERSISTENT_ROWS_" + item.tablename
        );
      }
    } finally {
      await db.end().catch(() => {});
    }
  }

  async function availablePort() {
    const server = net.createServer();

    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    const port = server.address().port;

    await new Promise(resolve => server.close(resolve));

    return port;
  }

  function send(port, method, body) {
    return new Promise((resolve, reject) => {
      const headers = {};

      if (body !== null) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] =
          Buffer.byteLength(body, "utf8");
      }

      const req = http.request({
        host: "127.0.0.1",
        port,
        path: ROUTE,
        method,
        headers,
        timeout: 5000
      }, res => {
        let text = "";

        res.setEncoding("utf8");

        res.on("data", chunk => {
          text += chunk;

          if (text.length > 8192) {
            req.destroy(new Error("RESPONSE_TOO_LARGE"));
          }
        });

        res.on("end", () => {
          try {
            resolve({
              status: res.statusCode,
              json: text ? JSON.parse(text) : null
            });
          } catch (_) {
            reject(new Error("INVALID_HTTP_JSON"));
          }
        });
      });

      req.on("error", reject);

      req.on("timeout", () => {
        req.destroy(new Error("HTTP_TIMEOUT"));
      });

      if (body !== null) {
        req.write(body);
      }

      req.end();
    });
  }

  async function stop(child) {
    if (
      child.exitCode !== null ||
      child.signalCode !== null
    ) {
      return;
    }

    let closed = false;

    const closePromise = new Promise(resolve => {
      child.once("close", () => {
        closed = true;
        resolve();
      });
    });

    if (!child.kill()) {
      throw new Error("CHILD_KILL_REJECTED");
    }

    await Promise.race([
      closePromise,
      delay(3000)
    ]);

    assert.equal(
      closed,
      true,
      "HTTP_CHILD_SHUTDOWN_UNCONFIRMED"
    );
  }

  test(
    "R142 real HTTP to disposable PostgreSQL negative path",
    { timeout: 25000 },
    async () => {
      await verifyZeroRows();

      console.log("PASS: INITIAL_13_TABLES_ZERO");
      console.log("PASS: DEDICATED_ROLE_AND_DATABASE");

      const port = await availablePort();

      const url = new URL(
        "postgresql://" + ROLE +
        "@127.0.0.1:55442/" + DB
      );

      url.password = password;

      const env = {
        HOST: "127.0.0.1",
        PORT: String(port),
        NODE_ENV: "test",
        [FLAG]: "1",
        DATABASE_URL: url.toString(),
        PAISARULE_REGISTRATION_AUTOMATIC_LOCAL_ENABLED: "1",
        PAISARULE_REGISTRATION_INTENT_TOKEN_SECRET:
          randomBytes(32).toString("hex"),
        PAISARULE_REGISTRATION_RATE_SECRET:
          randomBytes(32).toString("hex")
      };

      for (const name of [
        "SystemRoot", "WINDIR", "Path",
        "PATH", "TEMP", "TMP"
      ]) {
        if (process.env[name]) {
          env[name] = process.env[name];
        }
      }

      const child = spawn(
        process.execPath,
        [
          "--require",
          path.resolve(__filename),
          "server.js"
        ],
        {
          cwd: __dirname,
          env,
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"]
        }
      );

      let diagnostic = "";

      function capture(chunk) {
        diagnostic += String(chunk);
        diagnostic = diagnostic.slice(-16000);
      }

      child.stdout.on("data", capture);
      child.stderr.on("data", capture);

      let error = null;

      try {
        let ready = false;

        for (let i = 0; i < 70; i++) {
          if (child.exitCode !== null) {
            throw new Error("HTTP_SERVER_EXITED");
          }

          try {
            const r = await send(port, "GET", null);

            if (r.status === 405) {
              ready = true;
              break;
            }
          } catch (_) {
            // Continue readiness polling.
          }

          await delay(100);
        }

        assert.equal(ready, true, "HTTP_ROUTE_NOT_READY");

        console.log("PASS: REAL_HTTP_ROUTE_READY");

        const body = {
          registrationIntentId: randomUUID(),
          email: "r142test@gmail.com",
          challengeId: randomUUID(),
          bearerToken: "a".repeat(64),
          profile: {
            businessName: "R142 Test Finance",
            branchArea: "R142 Branch",
            ownerName: "R142 Owner",
            whatsapp: "9876543210",
            username: "r142testowner"
          },
          password: "R142StrongOwnerPass123!",
          confirmPassword: "R142StrongOwnerPass123!"
        };

        const {
          validateAutomaticRegistrationSubmit
        } = require(
          "./registrationAutomaticSubmitContract"
        );

        assert.equal(
          validateAutomaticRegistrationSubmit(body).ok,
          true
        );

        const response = await send(
          port,
          "POST",
          JSON.stringify(body)
        );

        assert.equal(response.status, 409);
        assert.equal(response.json.success, false);
        assert.equal(
          response.json.error,
          "REGISTRATION_NOT_READY"
        );

        assert.equal(
          diagnostic.includes(
            "R142_REAL_PROTECTED_POOL_CONSTRUCTED"
          ),
          true
        );

        assert.equal(
          diagnostic.includes("R142_REAL_PG_CONNECTED"),
          true
        );

        assert.equal(
          diagnostic.includes("R142_BEGIN_REQUESTED"),
          true
        );

        assert.equal(
          diagnostic.includes(
            "R142_REGISTRATION_SQL_REACHED"
          ),
          true
        );

        assert.equal(
          diagnostic.includes("R142_ROLLBACK_REQUESTED"),
          true
        );

        assert.equal(
          diagnostic.includes("R142_REAL_CLIENT_RELEASED"),
          true
        );

        assert.equal(
          diagnostic.includes(
            "R142_UNEXPECTED_COMMIT_ATTEMPT"
          ),
          false
        );

        console.log("PASS: HTTP_POST_REACHED_REAL_POSTGRES");
        console.log("PASS: HTTP_REGISTRATION_REJECTED_409");
        console.log("PASS: COORDINATOR_ROLLBACK_REQUESTED");
        console.log("PASS: NO_COMMIT_ATTEMPT");

      } catch (caught) {
        error = caught;
      } finally {
        try {
          await stop(child);
          console.log("PASS: HTTP_CHILD_STOPPED");
        } catch (stopError) {
          error = error || stopError;
        }
      }

      // The child must be stopped before independent
      // durable-state verification.
      try {
        await verifyZeroRows();
        console.log("PASS: FRESH_CONNECTION_13_TABLES_ZERO");
      } catch (verificationError) {
        error = verificationError;
        console.error("FAIL: DURABLE_STATE_VERIFICATION");
      }

      if (error) {
        throw error;
      }

      console.log(
        "D515-R142 NODE_RESULT : REAL_HTTP_NEGATIVE_PATH_PASS"
      );
    }
  );
}