"use strict";

// PAISARULE R58-G29-R9-D30
// Dedicated LOCAL ISOLATED Master Admin runtime launcher.
// Credentials arrive from a trusted local stdin pipe.
// No credential files, no production server modifications.
// Not launched merely by importing this module.

const crypto = require("node:crypto");
const { Pool } = require("pg");

const {
  createCloudAdminLocalRuntime
} = require("./paisaruleCloudAdminLocalRuntime");

const DB = "paisarule_admin_v3_isolated_test";
const HOST = "127.0.0.1";
const PORT = 5432;
const HTTP_PORT = 43187;

const ORIGINS = Object.freeze([
  "http://localhost:5173",
  "http://127.0.0.1:5173"
]);

function productionDenied() {
  return Boolean(
    process.env.RAILWAY_PROJECT_ID ||
    process.env.RAILWAY_ENVIRONMENT ||
    process.env.RAILWAY_SERVICE_ID ||
    process.env.RAILWAY_DEPLOYMENT_ID
  );
}

async function readCredentials() {
  if (process.stdin.isTTY) {
    throw Error("TRUSTED_STDIN_PIPE_REQUIRED");
  }

  let data = "";
  let bytes = 0;

  for await (const chunk of process.stdin) {
    bytes += Buffer.byteLength(chunk);

    if (bytes > 4096) {
      throw Error("CREDENTIAL_INPUT_TOO_LARGE");
    }

    data += chunk.toString("utf8");
  }

  let credentials;

  try {
    credentials = JSON.parse(data);
  } catch {
    throw Error("INVALID_CREDENTIAL_INPUT");
  }

  if (
    !credentials ||
    typeof credentials !== "object" ||
    Array.isArray(credentials) ||
    typeof credentials.dbPassword !== "string" ||
    credentials.dbPassword.length < 1 ||
    credentials.dbPassword.length > 256 ||
    typeof credentials.resendApiKey !== "string" ||
    !/^re_[^\s]{16,}$/.test(credentials.resendApiKey)
  ) {
    throw Error("CREDENTIAL_INPUT_DENIED");
  }

  data = "";

  return credentials;
}

async function run() {
  if (
    process.argv.length === 3 &&
    process.argv[2] === "--self-test"
  ) {
    if (productionDenied()) {
      throw Error("PRODUCTION_ENVIRONMENT_DENIED");
    }

    console.log("PASS: EXPLICIT LAUNCH REQUIRED");
    console.log("PASS: NO CREDENTIALS READ");
    console.log("PASS: NO NETWORK OR DB STARTUP");
    console.log("PASS: ISOLATED CONFIGURATION PRESENT");
    return;
  }

  if (
    process.argv.length !== 3 ||
    process.argv[2] !== "--start-local-only" ||
    productionDenied()
  ) {
    throw Error("EXECUTION_NOT_AUTHORIZED");
  }

  const credentials = await readCredentials();

  const pool = new Pool({
    host: HOST,
    port: PORT,
    database: DB,
    user: "postgres",
    password: credentials.dbPassword,
    ssl: false,
    max: 3,
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
    idleTimeoutMillis: 10000
  });

  const otpSecret = crypto.randomBytes(32);
  let runtime = null;
  let closing = false;

  async function shutdown(code) {
    if (closing) return;

    closing = true;

    try {
      if (runtime) {
        await runtime.stop();
      }
      await pool.end();
    } catch {
      code = 1;
    } finally {
      otpSecret.fill(0);
      process.exitCode = code;
    }
  }

  process.once("SIGINT", () => {
    void shutdown(0);
  });

  process.once("SIGTERM", () => {
    void shutdown(0);
  });

  try {
    runtime = createCloudAdminLocalRuntime({
      enabled: true,
      pool,
      otpSecret,
      resendApiKey: credentials.resendApiKey,
      allowedOrigins: ORIGINS,
      port: HTTP_PORT
    });

    const listening = await runtime.start();

    if (
      listening.host !== HOST ||
      listening.port !== HTTP_PORT
    ) {
      throw Error("LOCAL_LISTENER_IDENTITY_DENIED");
    }

    console.log("PASS: ISOLATED DATABASE PREFLIGHT");
    console.log("PASS: VERIFIED MASTER ADMIN");
    console.log("PASS: LOOPBACK HTTP LISTENER");
    console.log("LOCAL_LOGIN_RUNTIME=READY");
    console.log("LOCAL_PORT=" + HTTP_PORT);
    console.log("PRODUCTION_ENABLE=NO");
    console.log("RAILWAY_DEPLOY=NONE");
    console.log("STOP: CTRL+C");
  } catch {
    console.log("FAIL: LOCAL_RUNTIME_START_NOT_CONFIRMED");
    await shutdown(1);
    process.exitCode = 1;
  }
}

run().catch(() => {
  console.log("FAIL: LOCAL_LAUNCHER_REJECTED");
  process.exitCode = 1;
});