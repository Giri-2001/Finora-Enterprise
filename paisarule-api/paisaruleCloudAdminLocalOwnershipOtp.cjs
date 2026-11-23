"use strict";

// PAISARULE R58-G29-R9-D11-C2
// LOCAL ISOLATED DATABASE ONLY.
// Real delivery is HARD-DISABLED pending separate authorization.
// No HTTP endpoint. No automatic admin activation.

const crypto = require("node:crypto");
const { Pool } = require("pg");

const {
  createCloudAdminAtomicGrant
} = require("./paisaruleCloudAdminAtomicGrant");

const {
  createCloudAdminEmailVerificationIssuance
} = require("./paisaruleCloudAdminEmailVerificationIssuance");

const {
  createCloudAdminEmailVerification
} = require("./paisaruleCloudAdminEmailVerification");

const {
  createCloudAdminEnrollmentOtpDelivery
} = require("./paisaruleCloudAdminEnrollmentOtpDelivery");

const {
  createCloudAdminDeliveryClaim
} = require("./paisaruleCloudAdminDeliveryClaim");

const {
  createCloudAdminEnrollmentResendBridge
} = require("./paisaruleCloudAdminEnrollmentResendBridge");

const {
  createRegistrationOtpResendTransport
} = require("./registrationOtpResendTransport");

const DB = "paisarule_admin_v3_isolated_test";
const HOST = "127.0.0.1";
const PORT = 5432;
const ADMIN = "paisarule-master-admin";
const EMAIL = "d.girishkumar4171@gmail.com";
const SENDER = "noreply@paisarule.com";

// SECURITY LOCK: Keep false until separately approved.
const LIVE_DELIVERY_AUTHORIZED = false;

function hiddenPrompt(label, maximum = 256) {
  return new Promise((resolve, reject) => {
    const input = process.stdin;

    if (!input.isTTY ||
        typeof input.setRawMode !== "function") {
      reject(Error("TERMINAL_REQUIRED"));
      return;
    }

    let value = "";
    const wasRaw = input.isRaw === true;

    function cleanup() {
      input.removeListener("data", onData);
      input.setRawMode(wasRaw);
      input.pause();
    }

    function onData(chunk) {
      for (const ch of chunk.toString("utf8")) {
        if (ch === "\r" || ch === "\n") {
          cleanup();
          process.stdout.write("\n");
          resolve(value);
          return;
        }

        if (ch === "\u0003") {
          cleanup();
          reject(Error("CANCELLED"));
          return;
        }

        if (ch === "\b" || ch === "\u007f") {
          value = value.slice(0, -1);
          continue;
        }

        if (ch >= " " && value.length < maximum) {
          value += ch;
        }
      }
    }

    process.stdout.write(label);
    input.resume();
    input.setRawMode(true);
    input.on("data", onData);
  });
}

async function assertIsolatedDatabase(pool) {
  const result = await pool.query(
    `SELECT current_database() AS db,
            host(inet_server_addr())::text AS host,
            inet_server_port() AS port`
  );

  const row = result.rows[0];

  if (!row || row.db !== DB ||
      row.host !== HOST || Number(row.port) !== PORT) {
    throw Error("DATABASE_IDENTITY_DENIED");
  }

  console.log("PASS: ISOLATED DATABASE IDENTITY");
}

async function assertAdminReady(pool) {
  const result = await pool.query(
    `SELECT a.role, a.enabled,
       EXISTS (
         SELECT 1 FROM paisarule_admin.pin_credentials p
         WHERE p.admin_id = a.admin_id
       ) AS pin_exists,
       EXISTS (
         SELECT 1 FROM paisarule_admin.admin_emails e
         WHERE e.admin_id = a.admin_id
           AND e.email = $2
           AND e.verified_at IS NULL
       ) AS email_unverified
     FROM paisarule_admin.admins a
     WHERE a.admin_id = $1`,
    [ADMIN, EMAIL]
  );

  const row = result.rows[0];

  if (result.rowCount !== 1 ||
      row.role !== "MASTER_ADMIN" ||
      row.enabled !== false ||
      row.pin_exists !== true ||
      row.email_unverified !== true) {
    throw Error("ADMIN_NOT_ELIGIBLE");
  }

  const grants = await pool.query(
    `SELECT COUNT(*)::integer AS total
     FROM paisarule_admin.bootstrap_grants
     WHERE scope = 'EMAIL_OTP_ISSUE'
       AND consumed_at IS NULL
       AND revoked_at IS NULL`
  );

  if (grants.rows[0].total !== 0) {
    throw Error("OUTSTANDING_GRANT_REQUIRES_REVIEW");
  }

  const challenges = await pool.query(
    `SELECT COUNT(*)::integer AS total
     FROM paisarule_admin.email_verification_challenges
     WHERE admin_id = $1
       AND consumed_at IS NULL
       AND expires_at > NOW()`,
    [ADMIN]
  );

  if (challenges.rows[0].total !== 0) {
    throw Error("OUTSTANDING_CHALLENGE_REQUIRES_REVIEW");
  }

  console.log("PASS: MASTER ADMIN ELIGIBLE");
  console.log("PASS: NO OUTSTANDING OTP OR GRANT");
}

async function executeOwnershipVerification() {
  // This function cannot be reached while the security lock
  // LIVE_DELIVERY_AUTHORIZED remains false.

  const dbPassword = await hiddenPrompt(
    "LOCAL PostgreSQL password (hidden): "
  );

  const resendKey = await hiddenPrompt(
    "Resend API key (hidden): "
  );

  if (!/^re_[^\s]{16,}$/.test(resendKey)) {
    throw Error("RESEND_KEY_FORMAT_INVALID");
  }

  const pool = new Pool({
    host: HOST,
    port: PORT,
    database: DB,
    user: "postgres",
    password: dbPassword,
    ssl: false,
    max: 3,
    connectionTimeoutMillis: 5000
  });

  const hmacSecret = crypto.randomBytes(32);
  let issuedPayload = null;
  let grantId = null;
  let grantInserted = false;

  try {
    await assertIsolatedDatabase(pool);
    await assertAdminReady(pool);

    const transport = createRegistrationOtpResendTransport({
      apiKey: resendKey
    });

    const bridge = createCloudAdminEnrollmentResendBridge({
      enabled: true,
      sender: SENDER,
      transportSendMail: transport.sendMail
    });

    grantId = crypto.randomUUID();
    const grantSecret = crypto.randomBytes(32).toString("hex");

    const grantHash = crypto.createHash("sha256")
      .update(Buffer.from(grantSecret, "hex"))
      .digest("hex");

    const grantInsert = await pool.query(
      `INSERT INTO paisarule_admin.bootstrap_grants
        (grant_id, admin_id, scope, secret_hash, expires_at)
       VALUES ($1, $2, 'EMAIL_OTP_ISSUE', $3,
               NOW() + INTERVAL '5 minutes')
       RETURNING grant_id`,
      [grantId, ADMIN, grantHash]
    );

    if (grantInsert.rowCount !== 1) {
      throw Error("GRANT_CREATION_FAILED");
    }

    grantInserted = true;

    const operation = async (client, authority) => {
      if (authority.adminId !== ADMIN ||
          authority.scope !== "EMAIL_OTP_ISSUE") {
        return { success: false };
      }

      const issuer = createCloudAdminEmailVerificationIssuance(
        pool,
        hmacSecret,
        {
          transactionClient: client,
          authorizeBootstrap: async () => ({
            authorized: true,
            role: "MASTER_ADMIN",
            adminId: authority.adminId
          })
        }
      );

      issuedPayload = await issuer.issue();

      return {
        success: issuedPayload &&
          issuedPayload.success === true &&
          issuedPayload.pendingCommit === true
      };
    };

    const atomicGrant = createCloudAdminAtomicGrant({
      pool,
      scope: "EMAIL_OTP_ISSUE",
      operation,
      enabled: true
    });

    const issuance = {
      async issue() {
        const committed = await atomicGrant.execute({
          grantId,
          secret: grantSecret
        });

        if (!committed || committed.success !== true ||
            !issuedPayload ||
            issuedPayload.success !== true) {
          return { success: false };
        }

        return {
          success: true,
          challengeId: issuedPayload.challengeId,
          delivery: issuedPayload.delivery
        };
      }
    };

    const claim = createCloudAdminDeliveryClaim({
      pool,
      enabled: true,
      authorizeClaim: async () => ({
        authorized: true,
        role: "MASTER_ADMIN",
        adminId: ADMIN
      })
    });



    const delivery = createCloudAdminEnrollmentOtpDelivery({
      pool,
      issuance,
      claim,
      bridge,
      enabled: true
    });

    const sent = await delivery.issueAndDeliver();

    if (!sent || sent.success !== true) {
      throw Error("OTP_DELIVERY_NOT_CONFIRMED");
    }

    console.log("PASS: PROVIDER ACCEPTED OTP DELIVERY");
    console.log("CHECK: GMAIL INBOX / SPAM");

    const enteredOtp = await hiddenPrompt(
      "Enter Gmail ownership OTP (hidden): ",
      6
    );

    if (!/^[0-9]{6}$/.test(enteredOtp)) {
      throw Error("INVALID_OTP_FORMAT");
    }

    const verifier = createCloudAdminEmailVerification(
      pool,
      hmacSecret
    );

    const result = await verifier.verify({
      challengeId: sent.challengeId,
      otp: enteredOtp
    });

    if (!result || result.success !== true ||
        result.emailVerified !== true) {
      throw Error("EMAIL_VERIFICATION_FAILED");
    }

    const confirmation = await pool.query(
      `SELECT e.verified_at IS NOT NULL AS verified,
              a.enabled
       FROM paisarule_admin.admin_emails e
       JOIN paisarule_admin.admins a
         ON a.admin_id = e.admin_id
       WHERE e.admin_id = $1 AND e.email = $2`,
      [ADMIN, EMAIL]
    );

    if (confirmation.rowCount !== 1 ||
        confirmation.rows[0].verified !== true ||
        confirmation.rows[0].enabled !== false) {
      throw Error("FINAL_VERIFICATION_STATE_INVALID");
    }

    console.log("PASS: GMAIL OWNERSHIP VERIFIED");
    console.log("PASS: MASTER ADMIN STILL DISABLED");
    console.log("ADMIN_ACTIVATION=NOT_PERFORMED");
  }
  finally {
    if (issuedPayload && issuedPayload.delivery) {
      issuedPayload.delivery.otpCode = "";
    }

    if (grantInserted === true) {
      try {
        const cleanup = await pool.query(
          `UPDATE paisarule_admin.bootstrap_grants
           SET revoked_at = NOW()
           WHERE grant_id = $1
             AND admin_id = $2
             AND scope = 'EMAIL_OTP_ISSUE'
             AND consumed_at IS NULL
             AND revoked_at IS NULL
           RETURNING grant_id`,
          [grantId, ADMIN]
        );

        if (cleanup.rowCount === 1) {
          console.log("PASS: UNUSED OTP GRANT REVOKED");
        } else if (cleanup.rowCount === 0) {
          console.log("INFO: NO UNUSED GRANT TO REVOKE");
        } else {
          throw Error("GRANT_CLEANUP_ROWCOUNT_INVALID");
        }
      } catch {
        console.log("FAIL: GRANT_CLEANUP_NOT_CONFIRMED");
        process.exitCode = 1;
      }
    }
    hmacSecret.fill(0);
    await pool.end();
  }
}

async function main() {
  if (process.env.RAILWAY_PROJECT_ID) {
    throw Error("RAILWAY_ENVIRONMENT_DENIED");
  }

  const command = process.argv[2];

  if (process.argv.length !== 3 ||
      !["--dry-run", "--send-real-otp"].includes(command)) {
    throw Error("COMMAND_DENIED");
  }

  if (command === "--dry-run") {
    console.log("PASS: TRUSTED OTP MODULES LOADED");
    console.log("PASS: LOCAL TARGET CONFIGURED");
    console.log("LIVE_DELIVERY_AUTHORIZED=" +
      LIVE_DELIVERY_AUTHORIZED);
    console.log("DATABASE_CONNECTION=NONE");
    console.log("REAL_EMAIL_SENT=NO");
    console.log("R58-G29-R9-D11-C2 DRY_RUN : PASS");
    return;
  }

  // Mandatory authorization check before any prompts,
  // database connection or network activity.
  if (LIVE_DELIVERY_AUTHORIZED !== true) {
    console.log("PASS: UNAUTHORIZED LIVE DELIVERY BLOCKED");
    console.log("DATABASE_WRITES=NONE");
    console.log("REAL_EMAIL_SENT=NO");
    process.exitCode = 1;
    return;
  }

  await executeOwnershipVerification();
}

main().catch(error => {
  const safeCodes = new Set([
    "COMMAND_DENIED",
    "RAILWAY_ENVIRONMENT_DENIED",
    "DATABASE_IDENTITY_DENIED",
    "ADMIN_NOT_ELIGIBLE",
    "OUTSTANDING_GRANT_REQUIRES_REVIEW",
    "OUTSTANDING_CHALLENGE_REQUIRES_REVIEW",
    "RESEND_KEY_FORMAT_INVALID",
    "GRANT_CREATION_FAILED",
    "OTP_DELIVERY_NOT_CONFIRMED",
    "INVALID_OTP_FORMAT",
    "EMAIL_VERIFICATION_FAILED",
    "FINAL_VERIFICATION_STATE_INVALID",
    "CANCELLED",
    "TERMINAL_REQUIRED"
  ]);

  const code = safeCodes.has(error.message)
    ? error.message : "OWNERSHIP_VERIFICATION_FAILED";

  console.log("FAIL: " + code);
  process.exitCode = 1;
});