"use strict";

const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");

const MOCK_FLAG = "PAISARULE_D515_R141_MOCK";

if (process.env[MOCK_FLAG] === "1") {
  const Module = require("node:module");
  const originalLoad = Module._load;

  const {
    createProtectedPool
  } = require("./registrationRealHttpProtectedPoolR127");

  // This driver never connects to PostgreSQL.
  // It validates the actual Protected Pool wiring.

  class FakeDriverPool {
    constructor(config) {
      assert.equal(config.max, 1);
      assert.equal(config.ssl, false);
      assert.equal(
        config.options,
        "-c default_transaction_read_only=on"
      );

      console.log("R141_MOCK_POOL_CONSTRUCTED");
    }

    async connect() {
      console.log("R141_MOCK_CONNECTED");

      let active = false;

      return {
        async query(sql) {
          assert.equal(typeof sql, "string");

          const command = sql.trim().toUpperCase();

          if (
            command.includes("CURRENT_DATABASE()") &&
            command.includes("INET_SERVER_PORT()")
          ) {
            return {
              rows: [{
                db: "paisarule_d515_http_disposable",
                host: "127.0.0.1",
                port: 55442,
                version: 180007,
                readonly: "on"
              }]
            };
          }

          if (command === "BEGIN READ WRITE") {
            assert.equal(active, false);
            active = true;

            console.log("R141_MOCK_BEGIN");

            return { rows: [], rowCount: null };
          }

          if (command === "ROLLBACK") {
            assert.equal(active, true);
            active = false;

            console.log("R141_MOCK_ROLLBACK");

            return { rows: [], rowCount: null };
          }

          if (
            command.startsWith(
              "INSERT INTO PUBLIC.PAISARULE_REGISTRATION_INTENTS"
            )
          ) {
            assert.equal(active, true);

            console.log("R141_FIXTURE_SQL_ACCEPTED");

            return { rows: [], rowCount: 1 };
          }

          if (command.includes("COMMIT")) {
            throw new Error("R141_UNEXPECTED_DRIVER_COMMIT");
          }

          assert.equal(active, true);

          // Real coordinator SQL reaches this fake driver
          // and is deliberately rejected.
          console.log("R141_MOCK_SQL_BLOCKED");

          throw new Error("R141_SIMULATED_SQL_FAILURE");
        },

        release(destroy) {
          assert.equal(active, false);
          assert.equal(destroy, true);

          console.log("R141_MOCK_CLIENT_RELEASED");
        }
      };
    }

    async end() {
      console.log("R141_MOCK_DRIVER_CLOSED");
    }
  }

  class ProtectedMockPool {
    constructor(config) {
      assert.equal(
        typeof config.connectionString,
        "string"
      );

      // This is the ACTUAL hardened R127 Protected Pool.
      // Only its underlying database driver is fake.
      return createProtectedPool({
        connectionString: config.connectionString,
        PoolClass: FakeDriverPool,

        async fixture(client) {
          await client.query(
            "INSERT INTO public.paisarule_registration_intents " +
            "(registration_intent_id) VALUES ($1)",
            ["00000000-0000-4000-8000-000000000141"]
          );
        }
      });
    }
  }
  Module._load = function(request, parent, isMain) {
    if (request === "pg") {
      return { Pool: ProtectedMockPool };
    }

    return originalLoad.apply(this, arguments);
  };
}

if (process.env[MOCK_FLAG] !== "1") {
  const test = require("node:test");
  const http = require("node:http");
  const net = require("node:net");
  const path = require("node:path");
  const { spawn } = require("node:child_process");

  const ROUTE = "/registration/automatic/submit";

  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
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
        hostname: "127.0.0.1",
        port,
        path: ROUTE,
        method,
        headers,
        timeout: 3000
      }, res => {
        let text = "";

        res.setEncoding("utf8");

        res.on("data", chunk => {
          text += chunk;

          if (text.length > 8192) {
            req.destroy(new Error("R141_RESPONSE_TOO_LARGE"));
          }
        });

        res.on("end", () => {
          try {
            resolve({
              status: res.statusCode,
              json: text ? JSON.parse(text) : null
            });
          } catch (_) {
            reject(new Error("R141_RESPONSE_NOT_JSON"));
          }
        });
      });

      req.on("error", reject);

      req.on("timeout", () => {
        req.destroy(new Error("R141_HTTP_TIMEOUT"));
      });

      if (body !== null) {
        req.write(body);
      }

      req.end();
    });
  }

  async function stop(child) {
    if (child.exitCode !== null) {
      return;
    }

    if (child.signalCode !== null) {
      return;
    }

    const closed = new Promise(resolve => {
      child.once("close", resolve);
    });

    child.kill();

    const outcome = await Promise.race([
      closed.then(() => "CLOSED"),
      delay(3000).then(() => "TIMEOUT")
    ]);

    assert.equal(
      outcome,
      "CLOSED",
      "R141_HTTP_CHILD_SHUTDOWN_UNCONFIRMED"
    );
  }

  test(
    "R141 local HTTP with intercepted mock PostgreSQL",
    { timeout: 20000 },
    async () => {
      const port = await availablePort();

      const dummyUrl =
        "postgresql://paisarule_d515_test_runner:" +
        "placeholder@127.0.0.1:55442/" +
        "paisarule_d515_http_disposable";

      // Explicit allowlist: never inherit application,
      // Railway, PostgreSQL or NODE_OPTIONS variables.
      const env = {
        HOST: "127.0.0.1",
        PORT: String(port),
        NODE_ENV: "test",
        [MOCK_FLAG]: "1",
        DATABASE_URL: dummyUrl,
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
        diagnostic = diagnostic.slice(-12000);
      }

      child.stdout.on("data", capture);
      child.stderr.on("data", capture);

      try {
        let ready = false;

        for (let i = 0; i < 60; i++) {
          if (child.exitCode !== null) {
            throw new Error(
              "R141_SERVER_EXITED_BEFORE_READY"
            );
          }

          try {
            const response = await send(port, "GET", null);

            if (response.status === 405) {
              ready = true;
              break;
            }
          } catch (_) {
            // Server is not yet listening.
          }

          await delay(100);
        }

        assert.equal(
          ready,
          true,
          "R141_HTTP_ROUTE_NOT_READY"
        );

        console.log("PASS: REAL_HTTP_SERVER_STARTED");
        console.log("PASS: REGISTRATION_ROUTE_READY_405");

        const invalid = await send(port, "POST", "{}");

        assert.equal(invalid.json.success, false);
        assert.ok(invalid.status >= 400);
        assert.ok(invalid.status < 500);

        console.log("PASS: INVALID_HTTP_PAYLOAD_REJECTED");

        const body = {
          registrationIntentId:
            "123e4567-e89b-42d3-a456-426614174103",
          email: "r140test@gmail.com",
          challengeId:
            "223e4567-e89b-42d3-a456-426614174103",
          bearerToken: "a".repeat(64),
          profile: {
            businessName: "R141 Test Finance",
            branchArea: "R141 Branch",
            ownerName: "R141 Owner",
            whatsapp: "9876543210",
            username: "r140testowner"
          },
          password: "R140StrongOwnerPass123!",
          confirmPassword: "R140StrongOwnerPass123!"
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
          diagnostic.includes("R141_MOCK_POOL_CONSTRUCTED"),
          true
        );

        assert.equal(
          diagnostic.includes("R141_MOCK_CONNECTED"),
          true
        );

        assert.equal(
          diagnostic.includes("R141_MOCK_BEGIN"),
          true
        );

        assert.equal(
          diagnostic.includes("R141_MOCK_SQL_BLOCKED"),
          true
        );

        assert.equal(
          diagnostic.includes("R141_MOCK_ROLLBACK"),
          true
        );

        assert.equal(
          diagnostic.includes("R141_MOCK_CLIENT_RELEASED"),
          true
        );

        assert.equal(
          diagnostic.includes("R141_COMMIT_FORBIDDEN"),
          false
        );

        console.log("PASS: VALID_HTTP_REACHED_MOCK_SQL");
        console.log("PASS: HTTP_FAILURE_RESPONSE_409");
        console.log("PASS: MOCK_ROLLBACK_EXECUTED");
        console.log("PASS: MOCK_CLIENT_RELEASED");
        console.log("PASS: NO_COMMIT_ATTEMPT");
      } finally {
        await stop(child);
        console.log("PASS: HTTP_CHILD_STOPPED");
      }
    }
  );
}