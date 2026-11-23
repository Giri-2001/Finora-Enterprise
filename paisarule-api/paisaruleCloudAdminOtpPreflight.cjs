"use strict";

// PAISARULE R58-G29-R9-D11-C1
// Isolated database preflight only.
// No OTP generation, sending, verification or activation.

const { Pool } = require("pg");

const DB = "paisarule_admin_v3_isolated_test";
const HOST = "127.0.0.1";
const PORT = 5432;
const ADMIN = "paisarule-master-admin";
const EMAIL = "d.girishkumar4171@gmail.com";

async function hiddenPrompt(label) {
  if (!process.stdin.isTTY ||
      typeof process.stdin.setRawMode !== "function") {
    throw Error("INTERACTIVE_TERMINAL_REQUIRED");
  }

  return new Promise((resolve, reject) => {
    let value = "";
    const input = process.stdin;
    const previous = input.isRaw === true;

    function cleanup() {
      input.removeListener("data", handler);
      input.setRawMode(previous);
      input.pause();
    }

    function handler(buffer) {
      for (const char of buffer.toString("utf8")) {
        if (char === "\r" || char === "\n") {
          cleanup();
          process.stdout.write("\n");
          resolve(value);
          return;
        }

        if (char === "\u0003") {
          cleanup();
          reject(Error("USER_CANCELLED"));
          return;
        }

        if (char === "\b" || char === "\u007f") {
          value = value.slice(0, -1);
          continue;
        }

        if (char >= " " && value.length < 256) {
          value += char;
        }
      }
    }

    process.stdout.write(label);
    input.resume();
    input.setRawMode(true);
    input.on("data", handler);
  });
}

async function checkDatabase() {
  const password = await hiddenPrompt(
    "LOCAL PostgreSQL password (hidden): "
  );

  const pool = new Pool({
    host: HOST,
    port: PORT,
    database: DB,
    user: "postgres",
    password,
    ssl: false,
    max: 1,
    connectionTimeoutMillis: 5000,
    options: "-c default_transaction_read_only=on"
  });

  let client;
  let transaction = false;

  try {
    client = await pool.connect();

    await client.query("BEGIN READ ONLY");
    transaction = true;

    const identity = await client.query(
      `SELECT current_database() AS db,
              host(inet_server_addr())::text AS host,
              inet_server_port() AS port`
    );

    const row = identity.rows[0];

    if (!row ||
        row.db !== DB ||
        row.host !== HOST ||
        Number(row.port) !== PORT) {
      throw Error("DATABASE_IDENTITY_DENIED");
    }

    console.log("PASS: ISOLATED DATABASE IDENTITY [30%]");

    const state = await client.query(
      `SELECT
          a.role,
          a.enabled,
          EXISTS (
            SELECT 1
            FROM paisarule_admin.pin_credentials p
            WHERE p.admin_id = a.admin_id
          ) AS pin_exists,
          EXISTS (
            SELECT 1
            FROM paisarule_admin.admin_emails e
            WHERE e.admin_id = a.admin_id
              AND e.email = $2
              AND e.verified_at IS NULL
          ) AS gmail_unverified
       FROM paisarule_admin.admins a
       WHERE a.admin_id = $1`,
      [ADMIN, EMAIL]
    );

    if (state.rowCount !== 1) {
      throw Error("MASTER_ADMIN_RECORD_MISMATCH");
    }

    const admin = state.rows[0];

    if (admin.role !== "MASTER_ADMIN" ||
        admin.enabled !== false ||
        admin.pin_exists !== true ||
        admin.gmail_unverified !== true) {
      throw Error("ADMIN_PREFLIGHT_STATE_MISMATCH");
    }

    console.log("PASS: DISABLED MASTER ADMIN [50%]");
    console.log("PASS: PIN CREDENTIAL PRESENT");
    console.log("PASS: GMAIL REGISTERED UNVERIFIED");

    const challenges = await client.query(
      `SELECT
          COUNT(*)::integer AS total,
          COUNT(*) FILTER (
            WHERE expires_at > NOW()
              AND consumed_at IS NULL
          )::integer AS unexpired
       FROM paisarule_admin.email_verification_challenges
       WHERE admin_id = $1`,
      [ADMIN]
    );

    const grants = await client.query(
      `SELECT
          COUNT(*) FILTER (
            WHERE scope = 'EMAIL_OTP_ISSUE'
              AND consumed_at IS NULL
              AND revoked_at IS NULL
          )::integer AS unconsumed
       FROM paisarule_admin.bootstrap_grants`
    );

    const challengeState = challenges.rows[0];
    const grantState = grants.rows[0];

    console.log(
      "OTP_CHALLENGE_TOTAL=" + challengeState.total
    );
    console.log(
      "OTP_CHALLENGE_UNEXPIRED=" + challengeState.unexpired
    );
    console.log(
      "EMAIL_OTP_ISSUE_UNCONSUMED_GRANTS=" +
      grantState.unconsumed
    );

    if (Number(challengeState.unexpired) !== 0 ||
        Number(grantState.unconsumed) !== 0) {
      throw Error("PENDING_OTP_OR_GRANT_REQUIRES_REVIEW");
    }

    console.log("PASS: NO PENDING OTP OR GRANT [80%]");

    await client.query("ROLLBACK");
    transaction = false;

    console.log("PASS: READ-ONLY TRANSACTION CLOSED");
    console.log("PASS: ISOLATED OTP PREFLIGHT [100%]");
    console.log("R58-G29-R9-D11-C1 DB_CHECK : PASS");
  } finally {
    if (transaction && client) {
      try {
        await client.query("ROLLBACK");
      } catch {}
    }

    if (client) client.release();

    await pool.end();
  }
}

async function main() {
  const command = process.argv[2];

  if (process.argv.length !== 3 ||
      !["--dry-run", "--check-db", "--help"].includes(command)) {
    throw Error("COMMAND_NOT_AUTHORIZED");
  }

  if (process.env.RAILWAY_PROJECT_ID) {
    throw Error("RAILWAY_ENVIRONMENT_DENIED");
  }

  if (command === "--help") {
    console.log("Allowed: --dry-run, --check-db, --help");
    return;
  }

  if (command === "--dry-run") {
    console.log("PASS: PREFLIGHT CLI READY");
    console.log("PASS: LOCAL DATABASE TARGET");
    console.log("LIVE_EMAIL_SENDING=NOT_IMPLEMENTED");
    console.log("DATABASE_CONNECTION=NONE");
    console.log("DATABASE_WRITES=NONE");
    console.log("R58-G29-R9-D11-C1 DRY_RUN : PASS");
    return;
  }

  await checkDatabase();
}

main().catch(error => {
  const allowed = new Set([
    "COMMAND_NOT_AUTHORIZED",
    "RAILWAY_ENVIRONMENT_DENIED",
    "INTERACTIVE_TERMINAL_REQUIRED",
    "USER_CANCELLED",
    "DATABASE_IDENTITY_DENIED",
    "MASTER_ADMIN_RECORD_MISMATCH",
    "ADMIN_PREFLIGHT_STATE_MISMATCH",
    "PENDING_OTP_OR_GRANT_REQUIRES_REVIEW"
  ]);

  const reason = allowed.has(error.message)
    ? error.message
    : "LOCAL_PREFLIGHT_FAILED";

  console.log("FAIL: " + reason);
  console.log("R58-G29-R9-D11-C1 RESULT : FAIL");
  process.exitCode = 1;
});