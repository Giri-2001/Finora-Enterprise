"use strict";

const { randomUUID } = require("node:crypto");

const { normalizeGmail } =
  require("./registrationOtpVerification");

const { lockGmailOtpSecurity } =
  require("./registrationOtpGmailLock");

const { authorizeRegistrationIntent } =
  require("./registrationIntentAuth");

const { inspectVerifiedOtpForFinalSave } =
  require("./registrationFinalSaveGate");

const {
  validateRegistrationBusinessProfile
} = require("./registrationBusinessProfileContract");

const {
  insertRegistrationBusinessProfile
} = require("./registrationBusinessProfileAtomicInsert");

const { validateUsername } =
  require("./registrationUsernameAvailability");

const { insertRegistrationUsernameReservation } =
  require("./registrationUsernameReservationAtomicInsert");

const {
  provisionRegistrationBusinessAndBranch
} = require("./registrationBusinessBranchProvisioning");
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/*
 * INTERNAL APPLICATION SUBMISSION SERVICE.
 *
 * One checked-out PostgreSQL client.
 * Do not call within an existing transaction.
 *
 * No approval or Business activation here.
 * No public endpoint until schema migration,
 * authorization, and concurrency testing.
 */
async function submitRegistrationApplicationAtomic({
  client,
  registrationIntentId,
  email,
  challengeId,
  bearerToken,
  tokenSecret,
  rateSecret,
  profile,
  externalTransaction = false
}) {
  if (typeof externalTransaction !== "boolean") {
    throw new Error("INVALID_TRANSACTION_MODE");
  }
  if (!client || typeof client.query !== "function") {
    throw new Error("INVALID_DB_CLIENT");
  }

  const gmail = normalizeGmail(email);

  if (!gmail ||
      typeof registrationIntentId !== "string" ||
      !UUID.test(registrationIntentId) ||
      typeof challengeId !== "string" ||
      !UUID.test(challengeId) ||
      typeof bearerToken !== "string" ||
      !/^[a-f0-9]{64}$/.test(bearerToken)) {
    return { status: "INVALID_REQUEST" };
  }

  if (typeof tokenSecret !== "string" ||
      Buffer.byteLength(tokenSecret, "utf8") < 32) {
    throw new Error("INTENT_AUTH_SECRET_NOT_CONFIGURED");
  }

  if (typeof rateSecret !== "string" ||
      Buffer.byteLength(rateSecret, "utf8") < 32) {
    throw new Error("RATE_SECRET_NOT_CONFIGURED");
  }

  const intent = registrationIntentId.toLowerCase();
  const challenge = challengeId.toLowerCase();

  // Fail closed before opening a database transaction.
  const validatedProfile =
    validateRegistrationBusinessProfile(profile);

  if (!validatedProfile.ok) {
    return { status: "INVALID_BUSINESS_PROFILE" };
  }

  const usernameCheck =
    validateUsername(validatedProfile.value.username);

  if (!usernameCheck.valid ||
      usernameCheck.username !== validatedProfile.value.username) {
    return { status: "INVALID_BUSINESS_PROFILE" };
  }

  if (externalTransaction !== true) {
    await client.query("BEGIN");
  }

  let open = true;

  async function abort(status) {
    if (externalTransaction === true) {
      // The transaction belongs to the caller.
      // Never return a recoverable failure that a
      // caller could accidentally commit.
      throw new Error("REGISTRATION_EXTERNAL_TRANSACTION_ABORT");
    }

    await client.query("ROLLBACK");
    open = false;
    return { status };
  }

  try {
    const security = await lockGmailOtpSecurity({
      client,
      email: gmail,
      rateSecret
    });

    if (security.status === "LOCKED") {
      return await abort("LOCKED");
    }

    if (security.status === "NEW_CHALLENGE_REQUIRED") {
      return await abort("NEW_OTP_REQUIRED");
    }

    if (security.status !== "READY") {
      throw new Error("INVALID_GMAIL_SECURITY_STATE");
    }

    const authorized = await authorizeRegistrationIntent({
      client,
      registrationIntentId: intent,
      email: gmail,
      bearerToken,
      tokenSecret
    });

    if (authorized.status !== "AUTHORIZED") {
      return await abort(
        authorized.status === "INVALID_REQUEST"
          ? "UNAUTHORIZED"
          : authorized.status
      );
    }

    const eligible = await inspectVerifiedOtpForFinalSave({
      client,
      registrationIntentId: intent,
      email: gmail,
      challengeId: challenge
    });

    if (eligible.status !== "READY") {
      return await abort(eligible.status);
    }

    const businessId = randomUUID();
    const branchId = randomUUID();

    // One database clock value for both timestamps.
    // This INSERT creates PENDING application only.
    const inserted = await client.query(
      `WITH submission_clock AS (
         SELECT clock_timestamp() AS submitted_time
       )
       INSERT INTO paisarule_registration_applications (
         registration_intent_id,
         owner_email,
         business_id,
         branch_id,
         approval_status,
         submitted_at,
         review_due_at
       )
       SELECT
         $1, $2, $3, $4, 'PENDING',
         submitted_time,
         submitted_time + INTERVAL '24 hours'
       FROM submission_clock
       RETURNING registration_intent_id,
                 business_id,
                 branch_id,
                 approval_status`,
      [intent, gmail, businessId, branchId]
    );

    if (!inserted ||
        inserted.rowCount !== 1 ||
        !Array.isArray(inserted.rows) ||
        inserted.rows.length !== 1 ||
        inserted.rows[0].registration_intent_id !== intent ||
        inserted.rows[0].business_id !== businessId ||
        inserted.rows[0].branch_id !== branchId ||
        inserted.rows[0].approval_status !== "PENDING") {
      throw new Error("APPLICATION_INSERT_CONFLICT");
    }

    // Parent application and profile share one transaction.
    // Any failure rolls both back, without consuming the OTP.
    const profileInserted =
      await insertRegistrationBusinessProfile({
        client,
        registrationIntentId: intent,
        profile: validatedProfile.value
      });

    if (profileInserted.status !== "INSERTED" ||
        profileInserted.registrationIntentId !== intent) {
      throw new Error("PROFILE_INSERT_CONFLICT");
    }

    // Reserve username within the same transaction.
    // A failure must roll back application and profile.
    const usernameReservation =
      await insertRegistrationUsernameReservation({
        client,
        registrationIntentId: intent,
        username: validatedProfile.value.username
      });

    if (usernameReservation.status !== "RESERVED" ||
        usernameReservation.registrationIntentId !== intent) {
      throw new Error("USERNAME_RESERVATION_CONFLICT");
    }

    // PAISARULE D461-R6
    // Existing application, profile and username reservation
    // belong to this same Registration Final Save transaction.
    // Business and Branch remain LOCKED.
    const provisioned = await provisionRegistrationBusinessAndBranch({
      client,
      registration: {
        registrationIntentId: intent,
        businessId,
        branchId
      }
    });

    if (
      !provisioned ||
      provisioned.status !== "BUSINESS_BRANCH_PROVISIONED"
    ) {
      throw new Error("REGISTRATION_PROVISIONING_FAILED");
    }
    const consumedOtp = await client.query(
      `UPDATE paisarule_registration_otp
       SET consumed_at = clock_timestamp(),
           updated_at = clock_timestamp()
       WHERE registration_intent_id = $1
         AND email = $2
         AND challenge_id = $3
         AND request_id = $4
         AND verified_at IS NOT NULL
         AND verified_at <= expires_at
         AND consumed_at IS NULL
         AND revoked_at IS NULL
         AND EXISTS (
           SELECT 1
           FROM paisarule_otp_request_events AS delivery
           WHERE delivery.request_id =
                 paisarule_registration_otp.request_id
             AND delivery.challenge_id =
                 paisarule_registration_otp.challenge_id
             AND delivery.delivery_status = 'SENT'
         )
       RETURNING challenge_id`,
      [intent, gmail, challenge, eligible.requestId]
    );

    if (!consumedOtp ||
        consumedOtp.rowCount !== 1 ||
        !Array.isArray(consumedOtp.rows) ||
        consumedOtp.rows.length !== 1 ||
        consumedOtp.rows[0].challenge_id !== challenge) {
      throw new Error("OTP_CONSUMPTION_CONFLICT");
    }

    const consumedIntent = await client.query(
      `UPDATE paisarule_registration_intents
       SET consumed_at = clock_timestamp(),
           updated_at = clock_timestamp()
       WHERE registration_intent_id = $1
         AND email = $2
         AND revoked_at IS NULL
         AND consumed_at IS NULL
         AND expires_at > clock_timestamp()
       RETURNING registration_intent_id`,
      [intent, gmail]
    );

    if (!consumedIntent ||
        consumedIntent.rowCount !== 1 ||
        !Array.isArray(consumedIntent.rows) ||
        consumedIntent.rows.length !== 1 ||
        consumedIntent.rows[0].registration_intent_id !== intent) {
      throw new Error("INTENT_CONSUMPTION_CONFLICT");
    }

    if (externalTransaction !== true) {
      await client.query("COMMIT");
    }
    open = false;

    // No active Business or Branch is created.
    // IDs are reserved until approved.
    return {
      status: "PENDING",
      registrationIntentId: intent,
      businessId,
      branchId
    };
  } catch (error) {
    if (open && externalTransaction !== true) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Keep original transaction error.
      }
    }
    throw error;
  }
}

module.exports = {
  submitRegistrationApplicationAtomic
};