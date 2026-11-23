"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { spawn } = require("node:child_process");

// PRELOAD MODE: intercept the PostgreSQL driver
// BEFORE server.js loads. No real Pool is constructed.
if (process.env.R99_MOCK_PG_PRELOAD === "1") {
  const Module = require("node:module");
  const originalLoad = Module._load;

  class ForbiddenPool {
    on() {
      return this;
    }

    async connect() {
      console.log("R104_MOCK_PG_CONNECTED");

      let active = false;

      return {
        async query(sql) {
          assert.equal(typeof sql, "string");

          const command = sql.trim().toUpperCase();

          if (command === "BEGIN") {
            assert.equal(active, false);
            active = true;
            console.log("R104_MOCK_BEGIN");
            return { rows: [], rowCount: null };
          }

          if (command === "ROLLBACK") {
            assert.equal(active, true);
            active = false;
            console.log("R104_MOCK_ROLLBACK");
            return { rows: [], rowCount: null };
          }

          if (command === "COMMIT") {
            console.log("R104_UNEXPECTED_COMMIT");
            throw new Error("R104_COMMIT_FORBIDDEN");
          }

          assert.equal(active, true);
          console.log("R104_MOCK_SQL_REJECTED");
          throw new Error("R104_SQL_OPERATION_FORBIDDEN");
        },

        release() {
          assert.equal(active, false);
          console.log("R104_MOCK_CLIENT_RELEASED");
        }
      };
    }

    async query() {
      throw new Error("R99_REAL_DB_QUERY_FORBIDDEN");
    }

    async end() {
      return undefined;
    }
  }

  Module._load = function(request, parent, isMain) {
    if (request === "pg") {
      return { Pool: ForbiddenPool };
    }

    return originalLoad.apply(this, arguments);
  };
}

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

function send(port, method, body, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const headers = {
      ...extraHeaders
    };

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
      timeout: 3000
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
        let json = null;

        if (text.length > 0) {
          try {
            json = JSON.parse(text);
          } catch (error) {
            reject(new Error("INVALID_RESPONSE_JSON"));
            return;
          }
        }

        resolve({
          status: res.statusCode,
          json,
          headers: res.headers
        });
      });
    });

    req.on("error", reject);

    req.on("timeout", () => {
      req.destroy(new Error("HTTP_REQUEST_TIMEOUT"));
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

  let closeObserved = false;

  const closed = new Promise(resolve => {
    child.once("close", () => {
      closeObserved = true;
      resolve();
    });
  });

  if (!child.kill()) {
    throw new Error("R99_CHILD_KILL_REJECTED");
  }

  await Promise.race([
    closed,
    delay(3000)
  ]);

  if (
    !closeObserved ||
    (
      child.exitCode === null &&
      child.signalCode === null
    )
  ) {
    child.kill();
    throw new Error("R99_CHILD_CLEANUP_UNCONFIRMED");
  }
}

if (process.env.R99_MOCK_PG_PRELOAD !== "1") {
test(
  "R99 enabled localhost HTTP safety",
  { timeout: 25000 },
  async t => {
    assert.notEqual(
      process.env.R99_MOCK_PG_PRELOAD,
      "1"
    );

    const port = await availablePort();

    // Do not inherit database credentials, PG settings,
    // NODE_OPTIONS, Railway identifiers or external URLs.
    const env = {
      PORT: String(port),
      HOST: "127.0.0.1",
      NODE_ENV: "test",
      R99_MOCK_PG_PRELOAD: "1",

      // This is a dummy string. pg is mocked via preload.
      DATABASE_URL: "postgres://r99_invalid@127.0.0.1:1/r99",

      PAISARULE_REGISTRATION_AUTOMATIC_LOCAL_ENABLED: "1",

      PAISARULE_REGISTRATION_INTENT_TOKEN_SECRET:
        "R99_TEST_ONLY_TOKEN_SECRET_0123456789ABCDEFG",

      PAISARULE_REGISTRATION_RATE_SECRET:
        "R99_TEST_ONLY_RATE_SECRET_9876543210ABCDEFG"
    };

    for (const name of [
      "SystemRoot", "WINDIR", "Path", "PATH", "TEMP", "TMP"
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
      diagnostic = diagnostic.slice(-1500);
    }

    child.stdout.on("data", capture);
    child.stderr.on("data", capture);

    try {
      let ready = false;

      for (let i = 0; i < 50; i++) {
        if (child.exitCode !== null) {
          throw new Error(
            "SERVER_EXITED_BEFORE_READY: " + diagnostic
          );
        }

        try {
          const r = await send(port, "GET", null);

          if (r.status === 405) {
            ready = true;
            break;
          }

          throw new Error(
            "UNEXPECTED_READY_STATUS=" + r.status
          );
        } catch (error) {
          if (error.message.startsWith(
            "UNEXPECTED_READY_STATUS="
          )) {
            throw error;
          }

          await delay(100);
        }
      }

      assert.equal(
        ready, true,
        "ENABLED_SERVER_NOT_READY: " + diagnostic
      );

      console.log("PASS: ENABLED_HTTP_ROUTE_CONSTRUCTED");

      await t.test("GET rejected with 405", async () => {
        const r = await send(port, "GET", null);

        assert.equal(r.status, 405);
        assert.equal(r.json.success, false);

        console.log("PASS: GET_REJECTED_405");
      });

      await t.test("malformed JSON rejected", async () => {
        const r = await send(port, "POST", "{invalid");

        assert.equal(r.json.success, false);
        assert.ok(r.status >= 400 && r.status < 500);

        console.log(
          "PASS: MALFORMED_JSON_REJECTED_" + r.status
        );
      });

      await t.test("untrusted browser origin denied", async () => {
        const r = await send(port, "POST", "{}", {
          Origin: "https://untrusted.example"
        });

        assert.equal(r.status, 403);
        assert.equal(
          r.json.error,
          "REGISTRATION_BROWSER_ORIGIN_DENIED"
        );

        console.log("PASS: UNTRUSTED_ORIGIN_DENIED_403");
      });

      await t.test("allowed CORS preflight", async () => {
        const r = await send(port, "OPTIONS", null, {
          Origin: "http://localhost:5173",
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "content-type"
        });

        assert.equal(r.status, 204);
        assert.equal(r.json, null);
        assert.equal(
          r.headers["access-control-allow-origin"],
          "http://localhost:5173"
        );

        console.log("PASS: LOCAL_CORS_PREFLIGHT_204");
      });

      await t.test("empty registration rejected", async () => {
        const r = await send(port, "POST", "{}", {
          Origin: "http://localhost:5173"
        });

        assert.equal(r.json.success, false);
        assert.ok(r.status >= 400 && r.status < 500);

        console.log(
          "PASS: INVALID_REGISTRATION_REJECTED_" + r.status
        );
      });

      await t.test(
        "valid HTTP registration triggers mock rollback",
        async () => {

          const {
            validateAutomaticRegistrationSubmit
          } = require("./registrationAutomaticSubmitContract");

          const validBody = {
            registrationIntentId:
              "123e4567-e89b-42d3-a456-426614174103",
            email: "r103test@gmail.com",
            challengeId:
              "223e4567-e89b-42d3-a456-426614174103",
            bearerToken: "a".repeat(64),
            profile: {
              businessName: "R103 Test Finance",
              branchArea: "R103 Test Branch",
              ownerName: "R103 Test Owner",
              whatsapp: "9876543210",
              username: "r103testowner"
            },
            password: "R103StrongOwnerPass123!",
            confirmPassword: "R103StrongOwnerPass123!"
          };

          assert.equal(
            Object.keys(validBody).length, 7
          );

          const validation =
            validateAutomaticRegistrationSubmit(validBody);

          assert.equal(
            validation.ok,
            true,
            "R103_VALID_PAYLOAD_CONTRACT_MISMATCH"
          );

          console.log("PASS: SEVEN_FIELD_PAYLOAD_VALIDATED");

          const response = await send(
            port,
            "POST",
            JSON.stringify(validBody),
            {
              Origin: "http://localhost:5173"
            }
          );

          assert.equal(response.json.success, false);

          // The real Coordinator catches the mocked
          // connect() failure and cannot report success.
          assert.ok(
            [409, 503].includes(response.status),
            "UNEXPECTED_FAILURE_HTTP_STATUS"
          );

          assert.ok(
            diagnostic.includes("R104_MOCK_PG_CONNECTED"),
            "PG_BOUNDARY_NOT_REACHED"
          );

          // Child stdout can arrive after HTTP response.
          // Wait briefly for all mock lifecycle markers.
          const requiredMarkers = [
            "R104_MOCK_PG_CONNECTED",
            "R104_MOCK_BEGIN",
            "R104_MOCK_SQL_REJECTED",
            "R104_MOCK_ROLLBACK",
            "R104_MOCK_CLIENT_RELEASED"
          ];

          for (let attempt = 0; attempt < 20; attempt++) {
            if (requiredMarkers.every(
              marker => diagnostic.includes(marker)
            )) {
              break;
            }

            await delay(50);
          }

          for (const marker of requiredMarkers) {
            assert.ok(
              diagnostic.includes(marker),
              "MISSING_TRANSACTION_MARKER:" + marker
            );
          }

          assert.equal(
            diagnostic.includes("R104_UNEXPECTED_COMMIT"),
            false,
            "COMMIT_WAS_ATTEMPTED"
          );

          console.log("PASS: MOCK_BEGIN_EXECUTED");
          console.log("PASS: MOCK_SQL_FAILURE_ENFORCED");
          console.log("PASS: COORDINATOR_ROLLBACK_EXECUTED");
          console.log("PASS: MOCK_CLIENT_RELEASED");
          console.log("PASS: HTTP_REACHED_MOCK_PG_BOUNDARY");
          console.log("PASS: REAL_DATABASE_CONNECTION_BLOCKED");
          console.log("PASS: REGISTRATION_SUCCESS_DENIED");
        }
      );
      console.log("PASS: ALL_ENABLED_HTTP_SAFETY_CASES");
    } finally {
      await stop(child);
      console.log("PASS: LOCAL_SERVER_TERMINATED");
    }
  }
);
}
