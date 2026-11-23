"use strict";

// PAISARULE R58-G29-R9-C
// Trusted local isolated database only.
// Gmail enrollment only. No OTP delivery or activation.

const crypto = require("node:crypto");
const pg = require("pg");

const {
  createCloudAdminAtomicGrant
} = require("./paisaruleCloudAdminAtomicGrant");

const {
  createCloudAdminEmailEnrollment
} = require("./paisaruleCloudAdminEmailEnrollment");

const DB = "paisarule_admin_v3_isolated_test";
const HOST = "127.0.0.1";
const PORT = 5432;
const ADMIN_ID = "paisarule-master-admin";
const EMAIL = "d.girishkumar4171@gmail.com";

function hiddenPrompt(label) {
  return new Promise((resolve, reject) => {
    const input = process.stdin;

    if (!input.isTTY ||
        typeof input.setRawMode !== "function") {
      reject(Error("INTERACTIVE_TERMINAL_REQUIRED"));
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
      for (const char of chunk.toString("utf8")) {
        if (char === "\r" || char === "\n") {
          cleanup();
          process.stdout.write("\n");
          resolve(value);
          return;
        }

        if (char === "\u0003") {
          cleanup();
          process.stdout.write("\n");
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

    input.on("data", handle);
  });
}

async function main() {
  if (process.argv.length !== 3 ||
      process.argv[2] !== "--apply") {
    console.log("R9_C1_CLI_READY=YES");
    console.log("TARGET_DATABASE=" + DB);
    console.log("TARGET_EMAIL=" + EMAIL);
    console.log("DATABASE_CONNECTION=NONE");
    console.log("DATABASE_WRITES=NONE");
    return;
  }

  const password = await hiddenPrompt(
    "Local PostgreSQL password (hidden): "
  );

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

    const dbRow = identity.rows[0];

    if (!dbRow ||
        dbRow.db !== DB ||
        dbRow.host !== HOST ||
        Number(dbRow.port) !== PORT) {
      throw Error("DATABASE_IDENTITY_DENIED");
    }

    console.log("PASS: ISOLATED_DATABASE_IDENTITY");

    const existing = await pool.query(
      `SELECT a.admin_id, a.role, a.enabled,
              EXISTS (
                SELECT 1
                FROM paisarule_admin.pin_credentials p
                WHERE p.admin_id = a.admin_id
              ) AS pin_exists,
              (
                SELECT COUNT(*)::integer
                FROM paisarule_admin.admin_emails e
                WHERE e.admin_id = a.admin_id
              ) AS email_count
       FROM paisarule_admin.admins a
       WHERE a.admin_id = $1`,
      [ADMIN_ID]
    );

    if (existing.rowCount !== 1) {
      throw Error("MASTER_ADMIN_NOT_FOUND");
    }

    const admin = existing.rows[0];

    if (admin.role !== "MASTER_ADMIN" ||
        admin.enabled !== false ||
        admin.pin_exists !== true ||
        Number(admin.email_count) !== 0) {
      throw Error("EMAIL_ENROLLMENT_PRECHECK_FAILED");
    }

    console.log("PASS: DISABLED_ADMIN_AND_PIN");
    console.log("PASS: NO_PREVIOUS_GMAIL");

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
       ($1, $2, 'EMAIL_ENROLL', $3,
        NOW() + INTERVAL '5 minutes')
       RETURNING grant_id`,
      [grantId, ADMIN_ID, secretHash]
    );

    if (inserted.rowCount !== 1) {
      throw Error("EMAIL_GRANT_CREATION_FAILED");
    }

    console.log("PASS: EMAIL_ENROLL_GRANT_CREATED");

    const operation = async (client, identity) => {
      if (identity.adminId !== ADMIN_ID ||
          identity.scope !== "EMAIL_ENROLL") {
        return { success: false };
      }

      const service = createCloudAdminEmailEnrollment(pool, {
        transactionClient: client,
        authorizeBootstrap: async () => ({
          authorized: true,
          role: "MASTER_ADMIN",
          adminId: identity.adminId
        })
      });

      return service.enroll({ email: EMAIL });
    };

    const grant = createCloudAdminAtomicGrant({
      pool,
      scope: "EMAIL_ENROLL",
      operation,
      enabled: true
    });

    const result = await grant.execute({
      grantId,
      secret
    });

    if (!result || result.success !== true) {
      throw Error("ATOMIC_EMAIL_ENROLLMENT_FAILED");
    }

    const check = await pool.query(
      `SELECT e.email,
              e.verified_at,
              a.enabled
       FROM paisarule_admin.admin_emails e
       JOIN paisarule_admin.admins a
         ON a.admin_id = e.admin_id
       WHERE e.admin_id = $1
         AND e.email = $2`,
      [ADMIN_ID, EMAIL]
    );

    const consumed = await pool.query(
      `SELECT consumed_at IS NOT NULL AS consumed
       FROM paisarule_admin.bootstrap_grants
       WHERE grant_id = $1`,
      [grantId]
    );

    if (check.rowCount !== 1 ||
        check.rows[0].verified_at !== null ||
        check.rows[0].enabled !== false ||
        consumed.rowCount !== 1 ||
        consumed.rows[0].consumed !== true) {
      throw Error("EMAIL_POSTCHECK_FAILED");
    }

    console.log("PASS: MASTER_ADMIN_GMAIL_REGISTERED");
    console.log("PASS: GMAIL_REMAINS_UNVERIFIED");
    console.log("PASS: ADMIN_REMAINS_DISABLED");
    console.log("PASS: EMAIL_GRANT_CONSUMED");
    console.log("R58_G29_R9C2_RESULT=PASS");

  } finally {
    await pool.end();
  }
}

main().catch(error => {
  const allowed = new Set([
    "INTERACTIVE_TERMINAL_REQUIRED",
    "USER_CANCELLED",
    "DATABASE_IDENTITY_DENIED",
    "MASTER_ADMIN_NOT_FOUND",
    "EMAIL_ENROLLMENT_PRECHECK_FAILED",
    "EMAIL_GRANT_CREATION_FAILED",
    "ATOMIC_EMAIL_ENROLLMENT_FAILED",
    "EMAIL_POSTCHECK_FAILED"
  ]);

  const code = allowed.has(error.message)
    ? error.message
    : "LOCAL_EMAIL_ENROLLMENT_FAILED";

  console.error("FAIL: " + code);
  console.error("R58_G29_R9C2_RESULT=FAIL");

  process.exitCode = 1;
});