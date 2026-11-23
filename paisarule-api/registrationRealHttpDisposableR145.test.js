"use strict";

const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const { Client, Pool } = require("pg");

const {
  createProtectedPool
} = require("./registrationRealHttpProtectedPoolR127");

const FLAG = "PAISARULE_D515_R145_PRELOAD";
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
        fixture: async (client) => {
          const intent = process.env.R145_INTENT;
          const email = process.env.R145_EMAIL;
          const challenge = process.env.R145_CHALLENGE;
          const request = process.env.R145_REQUEST;
          const digest = process.env.R145_DIGEST;
          const suffix = process.env.R145_SUFFIX;

          assert.ok(intent && email && challenge);
          assert.ok(request && digest && suffix);

          await client.query(
            `INSERT INTO public.paisarule_registration_intents
             (registration_intent_id, email, token_digest,
              expires_at)
             VALUES ($1, $2, $3,
               clock_timestamp() + interval '60 minutes')`,
            [intent, email, digest]
          );

          const gmailKey = require("node:crypto")
            .createHash("sha256")
            .update("r145-gmail-" + suffix)
            .digest("hex");

          const ipKey = require("node:crypto")
            .createHash("sha256")
            .update("r145-ip-" + suffix)
            .digest("hex");

          await client.query(
            `INSERT INTO public.paisarule_otp_request_events
             (request_id, challenge_id, gmail_key, ip_key,
              delivery_status, delivery_updated_at)
             VALUES ($1, $2, $3, $4,
              'SENT', clock_timestamp())`,
            [request, challenge, gmailKey, ipKey]
          );

          const otpSalt = randomBytes(16).toString("hex");
          const otpDigest = randomBytes(32).toString("hex");

          await client.query(
            `WITH timeline AS (
               SELECT clock_timestamp()
                 - interval '2 minutes' AS issued
             )
             INSERT INTO public.paisarule_registration_otp
             (
               registration_intent_id, email, challenge_id,
               request_id, otp_salt, otp_digest,
               issued_at, expires_at, resend_after,
               verified_at
             )
             SELECT
               $1, $2, $3, $4, $5, $6,
               issued,
               issued + interval '10 minutes',
               issued + interval '1 minute',
               issued + interval '30 seconds'
             FROM timeline`,
            [
              intent, email, challenge, request,
              otpSalt, otpDigest
            ]
          );

          console.log("R145_VERIFIED_OTP_FIXTURE_INSERTED");
        }
      });

      console.log("R145_REAL_PROTECTED_POOL_CONSTRUCTED");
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

      console.log("R145_REAL_PG_CONNECTED");

      return {
        async query(sql, params) {
          const command = String(sql).trim().toUpperCase();

          if (command === "BEGIN") {
            console.log("R145_BEGIN_REQUESTED");
          } else if (command === "ROLLBACK") {
            console.log("R145_ROLLBACK_REQUESTED");
          } else if (command === "COMMIT") {
            console.log("R145_COMMIT_ATTEMPT_REACHED_GUARD");

            try {
              await client.query(sql, params);
              throw new Error("R145_COMMIT_RETURNED_UNEXPECTEDLY");
            } catch (error) {
              if (
                error.message ===
                "R127_COMMIT_FORCIBLY_BLOCKED"
              ) {
                console.log("R145_COMMIT_INTERCEPTED_ROLLBACK");
              }

              throw error;
            }
          } else {
            console.log("R145_REGISTRATION_SQL_REACHED");
          }

          return client.query(sql, params);
        },

        release() {
          client.release();
          console.log("R145_REAL_CLIENT_RELEASED");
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
    "R145 verified OTP real HTTP forced rollback",
    { timeout: 25000 },
    async () => {
      await verifyZeroRows();

      console.log("PASS: INITIAL_13_TABLES_ZERO");
      console.log("PASS: DEDICATED_ROLE_AND_DATABASE");

      const port = await availablePort();

      const {
        createRegistrationIntentCredential
      } = require("./registrationIntentAuth");

      const intent = randomUUID();
      const challenge = randomUUID();
      const requestId = randomUUID();
      const suffix = randomBytes(6).toString("hex");
      const email = "r145" + suffix + "@gmail.com";
      const username = "r145" + suffix;

      const tokenSecret = randomBytes(64).toString("hex");
      const rateSecret = randomBytes(64).toString("hex");

      const credential = createRegistrationIntentCredential({
        registrationIntentId: intent,
        email,
        tokenSecret
      });

      assert.ok(credential.bearerToken);
      assert.ok(credential.tokenDigest);

      console.log("PASS: REAL_INTENT_CREDENTIAL_CREATED");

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
          tokenSecret,
        PAISARULE_REGISTRATION_RATE_SECRET:
          rateSecret,
        R145_INTENT: intent,
        R145_EMAIL: email,
        R145_CHALLENGE: challenge,
        R145_REQUEST: requestId,
        R145_DIGEST: credential.tokenDigest,
        R145_SUFFIX: suffix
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
          registrationIntentId: intent,
          email,
          challengeId: challenge,
          bearerToken: credential.bearerToken,
          profile: {
            businessName: "R145 Test Finance",
            branchArea: "R145 Branch",
            ownerName: "R145 Owner",
            whatsapp: "9876543210",
            username
          },
          password: "R145StrongOwnerPass123!",
          confirmPassword: "R145StrongOwnerPass123!"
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
            "R145_REAL_PROTECTED_POOL_CONSTRUCTED"
          ),
          true
        );

        assert.equal(
          diagnostic.includes("R145_REAL_PG_CONNECTED"),
          true
        );

        assert.equal(
          diagnostic.includes("R145_BEGIN_REQUESTED"),
          true
        );

        assert.equal(
          diagnostic.includes(
            "R145_REGISTRATION_SQL_REACHED"
          ),
          true
        );

        assert.equal(
          diagnostic.includes("R145_ROLLBACK_REQUESTED"),
          true
        );

        assert.equal(
          diagnostic.includes("R145_REAL_CLIENT_RELEASED"),
          true
        );

        for (const marker of [
          "R145_REAL_PROTECTED_POOL_CONSTRUCTED",
          "R145_REAL_PG_CONNECTED",
          "R145_BEGIN_REQUESTED",
          "R145_VERIFIED_OTP_FIXTURE_INSERTED",
          "R145_REGISTRATION_SQL_REACHED",
          "R145_COMMIT_ATTEMPT_REACHED_GUARD",
          "R145_COMMIT_INTERCEPTED_ROLLBACK",
          "R145_ROLLBACK_REQUESTED",
          "R145_REAL_CLIENT_RELEASED"
        ]) {
          assert.equal(
            diagnostic.includes(marker),
            true,
            "MISSING_MARKER_" + marker
          );
        }

        console.log("PASS: HTTP_POST_REACHED_REAL_POSTGRES");
        console.log("PASS: HTTP_201_BLOCKED_RESPONSE_409");
        console.log("PASS: COORDINATOR_ROLLBACK_REQUESTED");
        console.log("PASS: COMMIT_INTERCEPTED_AND_ROLLED_BACK");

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
        "D515-R145 NODE_RESULT : VERIFIED_OTP_ROLLBACK_PASS"
      );
    }
  );
}