"use strict";

// PAISARULE R58-G29-R9
// Local isolated PostgreSQL bootstrap only.
// Not an HTTP route. No production connection.
// Explicit --apply required for database writes.

const crypto = require("node:crypto");
const pg = require("pg");

const {
  createCloudAdminAtomicGrant
} = require("./paisaruleCloudAdminAtomicGrant");

const {
  createCloudAdminEnrollment
} = require("./paisaruleCloudAdminEnrollment");

const DB = "paisarule_admin_v3_isolated_test";
const HOST = "127.0.0.1";
const PORT = 5432;
const ADMIN_ID = "paisarule-master-admin";

function hiddenPrompt(label) {
  return new Promise((resolve, reject) => {
    const input = process.stdin;

    if (!input.isTTY || typeof input.setRawMode !== "function") {
      reject(new Error("INTERACTIVE_TERMINAL_REQUIRED"));
      return;
    }

    let value = "";
    const previousRaw = input.isRaw === true;

    process.stdout.write(label);
    input.resume();
    input.setRawMode(true);

    function cleanup() {
      input.removeListener("data", handle);
      input.setRawMode(previousRaw);
      input.pause();
    }

    function handle(chunk) {
      const text = chunk.toString("utf8");

      for (const character of text) {
        if (character === "\r" || character === "\n") {
          cleanup();
          process.stdout.write("\n");
          resolve(value);
          return;
        }

        if (character === "\u0003") {
          cleanup();
          process.stdout.write("\n");
          reject(new Error("USER_CANCELLED"));
          return;
        }

        if (character === "\u007f" || character === "\b") {
          value = value.slice(0, -1);
          continue;
        }

        if (
          character >= " " &&
          character !== "\u007f" &&
          value.length < 256
        ) {
          value += character;
        }
      }
    }

    input.on("data", handle);
  });
}

async function main() {
  if (process.argv.length !== 3 ||
      process.argv[2] !== "--apply") {
    console.log("R9_CLI_READY=YES");
    console.log("DATABASE_WRITES=NOT_STARTED");
    console.log("EXPLICIT_APPLY_REQUIRED=YES");
    return;
  }

  const password = await hiddenPrompt(
    "Local PostgreSQL password (hidden): "
  );

  const pin = await hiddenPrompt(
    "Choose 10-digit Admin PIN (hidden): "
  );

  if (!/^[0-9]{10}$/.test(pin)) {
    throw new Error("PIN_MUST_BE_EXACTLY_10_DIGITS");
  }

  const confirmPin = await hiddenPrompt(
    "Confirm Admin PIN (hidden): "
  );

  if (pin !== confirmPin) {
    throw new Error("PIN_CONFIRMATION_MISMATCH");
  }

  const pool = new pg.Pool({
    host: HOST,
    port: PORT,
    database: DB,
    user: "postgres",
    password,
    ssl: false,
    max: 2,
    connectionTimeoutMillis: 5000
  });

  try {
    const identity = await pool.query(
      `SELECT current_database() AS db,
              host(inet_server_addr()) AS host,
              inet_server_port() AS port`
    );

    const row = identity.rows[0];

    if (!row ||
        row.db !== DB ||
        row.host !== HOST ||
        Number(row.port) !== PORT) {
      throw new Error("DATABASE_IDENTITY_DENIED");
    }

    console.log("PASS: ISOLATED_DATABASE_IDENTITY");

    const existing = await pool.query(
      `SELECT COUNT(*)::integer AS total
       FROM paisarule_admin.admins`
    );

    if (existing.rows.length !== 1 ||
        Number(existing.rows[0].total) !== 0) {
      throw new Error("ADMIN_DATABASE_NOT_EMPTY");
    }

    console.log("PASS: EMPTY_ADMIN_DATABASE");

    const secret = crypto.randomBytes(32).toString("hex");
    const grantId = crypto.randomUUID();

    const secretHash = crypto
      .createHash("sha256")
      .update(Buffer.from(secret, "hex"))
      .digest("hex");

    const inserted = await pool.query(
      `INSERT INTO paisarule_admin.bootstrap_grants
        (grant_id, admin_id, scope, secret_hash, expires_at)
       VALUES
        ($1, $2, 'ADMIN_ENROLL', $3, NOW() + INTERVAL '5 minutes')
       RETURNING grant_id`,
      [grantId, ADMIN_ID, secretHash]
    );

    if (inserted.rowCount !== 1) {
      throw new Error("GRANT_PROVISIONING_FAILED");
    }

    console.log("PASS: SINGLE_USE_GRANT_PROVISIONED");

    const operation = async (client, identity) => {
      if (identity.adminId !== ADMIN_ID ||
          identity.scope !== "ADMIN_ENROLL") {
        return { success: false };
      }

      const enrollment = createCloudAdminEnrollment(pool, {
        transactionClient: client,
        authorizeBootstrap: async () => ({
          authorized: true,
          role: "MASTER_ADMIN",
          adminId: identity.adminId
        })
      });

      return enrollment.enroll({ pin });
    };

    const grant = createCloudAdminAtomicGrant({
      pool,
      scope: "ADMIN_ENROLL",
      operation,
      enabled: true
    });

    const result = await grant.execute({
      grantId,
      secret
    });

    if (!result || result.success !== true) {
      throw new Error("ATOMIC_ENROLLMENT_FAILED");
    }

    const verified = await pool.query(
      `SELECT a.admin_id, a.role, a.enabled,
              EXISTS (
                SELECT 1
                FROM paisarule_admin.pin_credentials p
                WHERE p.admin_id = a.admin_id
              ) AS pin_exists
       FROM paisarule_admin.admins a
       WHERE a.admin_id = $1`,
      [ADMIN_ID]
    );

    const consumed = await pool.query(
      `SELECT consumed_at IS NOT NULL AS consumed
       FROM paisarule_admin.bootstrap_grants
       WHERE grant_id = $1`,
      [grantId]
    );

    const admin = verified.rows[0];

    if (verified.rowCount !== 1 ||
        admin.role !== "MASTER_ADMIN" ||
        admin.enabled !== false ||
        admin.pin_exists !== true ||
        consumed.rowCount !== 1 ||
        consumed.rows[0].consumed !== true) {
      throw new Error("POST_ENROLLMENT_VERIFICATION_FAILED");
    }

    console.log("PASS: MASTER_ADMIN_CREATED");
    console.log("PASS: PIN_CREDENTIAL_CREATED");
    console.log("PASS: ADMIN_REMAINS_DISABLED");
    console.log("PASS: BOOTSTRAP_GRANT_CONSUMED");
    console.log("R58_G29_R9B_RESULT=PASS");

  } finally {
    await pool.end();
  }
}

main().catch(error => {
  const allowed = new Set([
    "INTERACTIVE_TERMINAL_REQUIRED",
    "USER_CANCELLED",
    "PIN_MUST_BE_EXACTLY_10_DIGITS",
    "PIN_CONFIRMATION_MISMATCH",
    "DATABASE_IDENTITY_DENIED",
    "ADMIN_DATABASE_NOT_EMPTY",
    "GRANT_PROVISIONING_FAILED",
    "ATOMIC_ENROLLMENT_FAILED",
    "POST_ENROLLMENT_VERIFICATION_FAILED"
  ]);

  const code = allowed.has(error.message)
    ? error.message
    : "LOCAL_ENROLLMENT_FAILED";

  console.error("FAIL: " + code);
  console.error("R58_G29_R9B_RESULT=FAIL");
  process.exitCode = 1;
});