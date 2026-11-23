"use strict";

const assert = require("node:assert/strict");
const {
  randomUUID,
  randomBytes,
  createHash
} = require("node:crypto");

const { Client } = require("pg");

const {
  createRegistrationIntentCredential
} = require("./registrationIntentAuth");

const {
  executeAutomaticRegistrationIntegration
} = require("./registrationAutomaticIntegration");

const {
  verifyLockedSelfRegisteredOwner
} = require("./registrationLockedAccessVerification");

const TABLES = Object.freeze([
  "paisarule_approval_confirmation_deliveries",
  "paisarule_branches",
  "paisarule_businesses",
  "paisarule_otp_request_events",
  "paisarule_owner_credentials",
  "paisarule_owner_setup_invitations",
  "paisarule_owner_username_reservations",
  "paisarule_owner_welcome_outbox",
  "paisarule_registration_application_profiles",
  "paisarule_registration_applications",
  "paisarule_registration_intents",
  "paisarule_registration_otp",
  "paisarule_registration_otp_gmail_security"
]);

const CONFIG = Object.freeze({
  host: "127.0.0.1",
  port: 55442,
  database: "paisarule_pg18_registration_staging",
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  ssl: false,
  connectionTimeoutMillis: 5000,
  query_timeout: 10000,
  options: "-c default_transaction_read_only=on",
  application_name: "paisarule-r96-rollback-harness"
});

async function verifyIdentity(db) {
  const r = await db.query(`
    SELECT
      current_database() AS database,
      inet_server_addr()::text AS address,
      inet_server_port() AS port,
      current_setting('server_version_num')::integer AS version,
      current_setting('transaction_read_only') AS readonly
  `);

  const row = r.rows[0];

  assert.equal(
    row.database,
    "paisarule_pg18_registration_staging"
  );

  assert.equal(row.address, "127.0.0.1/32");
  assert.equal(row.port, 55442);
  assert.ok(row.version >= 180000);
  assert.equal(row.readonly, "on");
}

async function tableCounts(db) {
  const found = {};

  for (const name of TABLES) {
    const r = await db.query(
      `SELECT count(*)::integer AS n FROM public."${name}"`
    );

    found[name] = r.rows[0].n;
  }

  return found;
}

function newHex() {
  return randomBytes(32).toString("hex");
}

async function main() {

  for (const name of [
    "DATABASE_URL",
    "RAILWAY_PROJECT_ID",
    "RAILWAY_ENVIRONMENT_ID"
  ]) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(
        process.env, name
      ),
      false
    );
  }

  assert.ok(CONFIG.user);
  assert.ok(CONFIG.password);

  const db = new Client(CONFIG);

  let connected = false;
  let transactionOpen = false;
  let verifier = null;

  const state = {
    begun: 0,
    commitIntercepted: 0,
    rollbackCommands: 0,
    released: 0,
    fixtureCreated: 0,
    finalSaveReached: false,
    credentialsReached: false,
    lockedVerificationReached: false
  };

  const intent = randomUUID();
  const challenge = randomUUID();
  const request = randomUUID();

  const suffix = randomBytes(6).toString("hex");

  const email = `r96${suffix}@gmail.com`;
  const username = `r96${suffix}`;

  // Unique test-only secrets. Never printed or exported.
  const tokenSecret = newHex() + newHex();
  const rateSecret = newHex() + newHex();

  const intentCredential = createRegistrationIntentCredential({
    registrationIntentId: intent,
    email,
    tokenSecret
  });

  const fixture = async () => {

    await db.query(
      `INSERT INTO public.paisarule_registration_intents
       (registration_intent_id, email, token_digest,
        expires_at)
       VALUES ($1, $2, $3,
        clock_timestamp() + interval '60 minutes')`,
      [intent, email, intentCredential.tokenDigest]
    );

    const gmailKey = createHash("sha256")
      .update("r96-gmail-" + suffix)
      .digest("hex");

    const ipKey = createHash("sha256")
      .update("r96-ip-" + suffix)
      .digest("hex");

    await db.query(
      `INSERT INTO public.paisarule_otp_request_events
       (request_id, challenge_id, gmail_key, ip_key,
        delivery_status, delivery_updated_at)
       VALUES ($1, $2, $3, $4, 'SENT', clock_timestamp())`,
      [request, challenge, gmailKey, ipKey]
    );

    const otpSalt = randomBytes(16).toString("hex");
    const otpDigest = newHex();

    await db.query(
      `WITH timeline AS (
         SELECT clock_timestamp()
           - interval '2 minutes' AS issued
       )
       INSERT INTO public.paisarule_registration_otp
       (
         registration_intent_id,
         email,
         challenge_id,
         request_id,
         otp_salt,
         otp_digest,
         issued_at,
         expires_at,
         resend_after,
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

    state.fixtureCreated++;

    console.log("PASS: SYNTHETIC_INTENT_AND_OTP_CREATED");
  };

  try {
    await db.connect();
    connected = true;

    await verifyIdentity(db);
    console.log("PASS: LOCAL_STAGING_IDENTITY");

    const initial = await tableCounts(db);

    assert.equal(Object.keys(initial).length, 13);

    if (Object.values(initial).some(n => n !== 0)) {
      throw new Error(
        "STAGING_NOT_EMPTY_ABORT_BEFORE_WRITES"
      );
    }

    console.log("PASS: THIRTEEN_TABLES_INITIAL_ZERO");

    // Enable writes only AFTER the exact database identity
    // and empty staging baseline have been verified.
    await db.query(
      "SET default_transaction_read_only = off"
    );

    const protectedClient = {

      async query(sql, params) {

        assert.equal(typeof sql, "string");

        const normalized = sql.trim().toUpperCase();

        if (normalized === "COMMIT") {
          state.commitIntercepted++;

          // Never forward COMMIT to PostgreSQL.
          await db.query("ROLLBACK");
          transactionOpen = false;
          state.rollbackCommands++;

          throw new Error("R96_COMMIT_FORCIBLY_BLOCKED");
        }

        if (normalized === "BEGIN") {
          assert.equal(state.begun, 0);
          state.begun++;

          await db.query("BEGIN");
          transactionOpen = true;

          await fixture();

          return { rows: [], rowCount: null };
        }

        if (normalized === "ROLLBACK") {
          state.rollbackCommands++;
          transactionOpen = false;
          return db.query("ROLLBACK");
        }

        // All real registration queries share one client.
        return db.query(sql, params);
      },

      release() {
        state.released++;
      }
    };

    const pool = {
      async connect() {
        return protectedClient;
      }
    };

    const result =
      await executeAutomaticRegistrationIntegration({
        pool,

        finalSaveArgs: {
          registrationIntentId: intent,
          email,
          challengeId: challenge,
          bearerToken: intentCredential.bearerToken,
          tokenSecret,
          rateSecret,
          profile: {
            businessName: "R96 Staging Finance",
            branchArea: "R96 Test Branch",
            ownerName: "R96 Test Owner",
            whatsapp: "9876543210",
            username
          }
        },

        password: "R96SecureOwnerPass123!",
        confirmPassword: "R96SecureOwnerPass123!",

        // Real Final Save and Credentials adapters are
        // used by coordinator defaults.

        async initializeSubscription({
          client,
          registration
        }) {
          state.lockedVerificationReached = true;

          const checked =
            await verifyLockedSelfRegisteredOwner({
              client,
              registration
            });

          if (
            checked.status !==
            "LOCKED_REGISTRATION_VERIFIED"
          ) {
            throw new Error(
              "R96_REAL_LOCKED_VERIFICATION_FAILED"
            );
          }

          return {
            status: "SUBSCRIPTION_ACCESS_LOCKED"
          };
        }
      });

    assert.equal(result.success, false);
    assert.equal(
      result.status,
      "REGISTRATION_FAILED_OR_UNCONFIRMED"
    );

    state.finalSaveReached =
      state.fixtureCreated === 1 &&
      state.commitIntercepted === 1;

    state.credentialsReached =
      state.commitIntercepted === 1;

    assert.equal(state.begun, 1);
    assert.equal(state.fixtureCreated, 1);
    assert.equal(state.commitIntercepted, 1);
    assert.ok(state.rollbackCommands >= 1);
    assert.equal(state.released, 1);
    assert.equal(state.lockedVerificationReached, true);

    console.log("PASS: REAL_FINAL_SAVE_AND_CREDENTIAL_FLOW");
    console.log("PASS: REAL_LOCKED_ACCESS_SQL_VERIFIED");
    console.log("PASS: COORDINATOR_COMMIT_INTERCEPTED");
    console.log("PASS: REGISTRATION_SUCCESS_DENIED");

  } finally {

    if (connected && transactionOpen) {
      await db.query("ROLLBACK");
      transactionOpen = false;
      console.log("PASS: DEFENSIVE_ROLLBACK");
    }

    if (connected) {
      await db.end();
    }

    // Independent connection confirms no durable writes.
    if (connected) {

      verifier = new Client(CONFIG);

      try {
        await verifier.connect();
        await verifyIdentity(verifier);

        const after = await tableCounts(verifier);

        assert.equal(Object.keys(after).length, 13);

        for (const name of TABLES) {
          assert.equal(
            after[name],
            0,
            "PERSISTENT_ROWS_FOUND_IN_" + name
          );
        }

        console.log(
          "PASS: FRESH_CONNECTION_13_TABLES_ALL_ZERO"
        );

      } finally {
        await verifier.end();
      }
    }
  }

  assert.equal(state.commitIntercepted, 1);
  assert.equal(state.lockedVerificationReached, true);

  console.log("D515-R96 NODE_RESULT : PASS");
}

main().catch(error => {
  console.error("D515-R96 NODE_RESULT : FAIL");
  console.error("CHECK=" + error.message);
  process.exitCode = 1;
});