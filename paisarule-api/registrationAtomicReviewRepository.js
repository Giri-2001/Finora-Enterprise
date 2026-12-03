"use strict";

const {
  createAutomaticHistoryBridge
}=require("./ownerAutomaticEmailHistoryBridge.D521");

const automaticHistory=createAutomaticHistoryBridge();

// PAISARULE D520-R13
// Atomic decision and durable delivery queue.
// Not mounted in server.js.
// No network calls or automatic scheduling.

const {
  createOwnerSetupToken,
  buildOwnerSetupUrl
} = require("./registrationOwnerSetupToken");

const {
  encryptWelcomePayload
} = require("./ownerWelcomeOutboxCrypto");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const REVIEWER =
  /^[A-Za-z0-9._:@-]{3,100}$/;

const GMAIL =
  /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/i;

const SYSTEM_REVIEWER =
  "system:auto-approval";

function requireOne(result, code) {
  if (
    !result ||
    result.rowCount !== 1 ||
    !Array.isArray(result.rows) ||
    result.rows.length !== 1
  ) {
    throw Error(code);
  }

  return result.rows[0];
}

function createAtomicRegistrationReviewRepository({
  assertDatabaseIdentity,
  encryptionKey,
  keyId
} = {}) {

  if (
    typeof assertDatabaseIdentity !== "function" ||
    !Buffer.isBuffer(encryptionKey) ||
    encryptionKey.length !== 32 ||
    typeof keyId !== "string" ||
    !/^[A-Za-z0-9_-]{1,32}$/.test(keyId)
  ) {
    throw Error("ATOMIC_REVIEW_DEPENDENCIES_REQUIRED");
  }

  async function execute(input, automatic) {

    if (
      !input ||
      input.authorized !== true
    ) {
      throw Error("ADMIN_AUTHORIZATION_REQUIRED");
    }

    const {
      pool,
      registrationIntentId,
      decision,
      reviewerId,
      reason
    } = input;

    if (
      !pool ||
      typeof pool.connect !== "function" ||
      typeof registrationIntentId !== "string" ||
      !UUID.test(registrationIntentId) ||
      !["APPROVED", "REJECTED"].includes(decision) ||
      typeof reviewerId !== "string" ||
      !REVIEWER.test(reviewerId)
    ) {
      throw Error("INVALID_REVIEW_REQUEST");
    }

    if (
      automatic
        ? (
            reviewerId !== SYSTEM_REVIEWER ||
            decision !== "APPROVED"
          )
        : reviewerId.toLowerCase() === SYSTEM_REVIEWER
    ) {
      throw Error("INVALID_REVIEW_AUTHORITY");
    }

    const declineReason =
      typeof reason === "string" ? reason.trim() : "";

    if (
      decision === "REJECTED" &&
      (
        declineReason.length < 10 ||
        declineReason.length > 500 ||
        /[\x00-\x1f\x7f]/.test(declineReason)
      )
    ) {
      throw Error("REJECTION_REASON_REQUIRED");
    }

    if (
      decision === "APPROVED" &&
      reason !== undefined &&
      reason !== null &&
      reason !== ""
    ) {
      throw Error("APPROVAL_REASON_NOT_ALLOWED");
    }

    const id = registrationIntentId.toLowerCase();
    const client = await pool.connect();

    let active = false;
    let discard = false;

    async function stop(status) {
      await client.query("ROLLBACK");
      active = false;

      return Object.freeze({
        success: false,
        status
      });
    }

    try {

      await client.query("BEGIN");
      active = true;

      // Trusted identity guard on the same client.
      await assertDatabaseIdentity(client);

      await client.query(
        "SET LOCAL search_path = pg_catalog, public"
      );

      await client.query(
        "SET LOCAL lock_timeout = '5s'"
      );

      await client.query(
        "SET LOCAL statement_timeout = '10s'"
      );

      const selected = await client.query(
        `SELECT registration_intent_id,
                approval_status,
                owner_email,
                business_id,
                branch_id,
                review_due_at
         FROM public.paisarule_registration_applications
         WHERE registration_intent_id = $1
         FOR UPDATE`,
        [id]
      );

      if (selected.rowCount === 0) {
        return await stop("NOT_FOUND");
      }

      const application = requireOne(
        selected,
        "APPLICATION_LOOKUP_UNCONFIRMED"
      );

      if (application.approval_status !== "PENDING") {
        return await stop("ALREADY_REVIEWED");
      }

      // Automatic eligibility is rechecked after
      // obtaining the application row lock.

      const clock = requireOne(
        await client.query(
          `SELECT clock_timestamp() AS db_now`
        ),
        "DATABASE_CLOCK_UNCONFIRMED"
      );

      const dbNow = new Date(clock.db_now);

      if (!Number.isFinite(dbNow.getTime())) {
        throw Error("DATABASE_CLOCK_INVALID");
      }

      if (automatic) {

        const due = new Date(
          application.review_due_at
        ).getTime();

        if (
          application.review_due_at == null ||
          !Number.isFinite(due)
        ) {
          throw Error("REVIEW_DEADLINE_INVALID");
        }

        if (due > dbNow.getTime()) {
          return await stop("NOT_DUE");
        }
      }

      // Validate authoritative Registration profile
      // and the already provisioned locked branch.

      const profile = requireOne(
        await client.query(
          `SELECT p.owner_name,
                  p.business_name,
                  p.branch_area,
                  p.username,
                  u.reservation_status
           FROM public.paisarule_registration_application_profiles p
           JOIN public.paisarule_owner_username_reservations u
             ON u.registration_intent_id =
                p.registration_intent_id
            AND u.username = p.username
           JOIN public.paisarule_businesses b
             ON b.registration_intent_id =
                p.registration_intent_id
            AND b.business_id = $2
           JOIN public.paisarule_branches br
             ON br.registration_intent_id =
                p.registration_intent_id
            AND br.business_id = b.business_id
            AND br.branch_id = $3
           WHERE p.registration_intent_id = $1
             AND b.access_status = 'LOCKED'
             AND br.access_status = 'LOCKED'
           FOR UPDATE OF u`,
          [
            id,
            application.business_id,
            application.branch_id
          ]
        ),
        "REGISTRATION_PROFILE_OR_BRANCH_UNCONFIRMED"
      );

      if (
        profile.reservation_status !== "PENDING" ||
        typeof application.owner_email !== "string" ||
        !GMAIL.test(application.owner_email) ||
        application.owner_email.length > 254
      ) {
        throw Error("REGISTRATION_NOT_ELIGIBLE");
      }

      for (const field of [
        profile.owner_name,
        profile.business_name,
        profile.branch_area,
        profile.username
      ]) {
        if (
          typeof field !== "string" ||
          !field ||
          field.trim() !== field ||
          /[\x00-\x1f\x7f]/.test(field)
        ) {
          throw Error("REGISTRATION_PROFILE_INVALID");
        }
      }

      const credential = await client.query(
        `SELECT 1
         FROM public.paisarule_owner_credentials
         WHERE registration_intent_id = $1`,
        [id]
      );

      if (credential.rowCount !== 0) {
        throw Error("UNEXPECTED_EXISTING_CREDENTIAL");
      }

      const updated = requireOne(
        await client.query(
          `UPDATE public.paisarule_registration_applications
           SET approval_status = $2,
               reviewed_at = clock_timestamp(),
               reviewed_by = $3,
               decline_reason = $4,
               updated_at = clock_timestamp()
           WHERE registration_intent_id = $1
             AND approval_status = 'PENDING'
           RETURNING registration_intent_id,
                     approval_status,
                     reviewed_at,
                     reviewed_by`,
          [
            id,
            decision,
            reviewerId,
            decision === "REJECTED"
              ? declineReason
              : null
          ]
        ),
        "REVIEW_UPDATE_CONFLICT"
      );

      if (
        updated.registration_intent_id !== id ||
        updated.approval_status !== decision
      ) {
        throw Error("REVIEW_RESULT_MISMATCH");
      }

      if (decision === "APPROVED") {

        const issuedAt = dbNow.toISOString();

        const expiresAt = new Date(
          dbNow.getTime() + 86400000
        ).toISOString();

        const invitation = createOwnerSetupToken();

        if (
          !invitation ||
          typeof invitation.token !== "string" ||
          !/^[a-f0-9]{64}$/.test(invitation.tokenHash)
        ) {
          throw Error("SETUP_TOKEN_GENERATION_FAILED");
        }

        const envelope = encryptWelcomePayload({
          key: encryptionKey,
          keyId,
          payload: {
            registrationIntentId: id,
            setupUrl: buildOwnerSetupUrl(
              invitation.token
            ),
            recipientEmail: application.owner_email,
            expiresAt
          }
        });

        requireOne(
          await client.query(
            `INSERT INTO
               public.paisarule_owner_setup_invitations (
                 registration_intent_id,
                 token_hash,
                 issued_at,
                 expires_at,
                 delivery_status,
                 created_at,
                 updated_at
               )
             VALUES (
               $1,$2,$3,$4,'NOT_SENT',
               clock_timestamp(),
               clock_timestamp()
             )
             RETURNING registration_intent_id`,
            [
              id,
              invitation.tokenHash,
              issuedAt,
              expiresAt
            ]
          ),
          "SETUP_INVITATION_INSERT_FAILED"
        );

        requireOne(
          await client.query(
            `INSERT INTO
               public.paisarule_owner_welcome_outbox (
                 registration_intent_id,
                 encrypted_payload,
                 delivery_status,
                 created_at,
                 updated_at
               )
             VALUES (
               $1,$2::jsonb,'NOT_SENT',
               clock_timestamp(),
               clock_timestamp()
             )
             RETURNING registration_intent_id`,
            [id, JSON.stringify(envelope)]
          ),
          "WELCOME_QUEUE_INSERT_FAILED"
        );

      } else {

        requireOne(
          await client.query(
            `UPDATE
               public.paisarule_owner_username_reservations
             SET reservation_status = 'CANCELLED',
                 updated_at = clock_timestamp()
             WHERE registration_intent_id = $1
               AND reservation_status = 'PENDING'
             RETURNING registration_intent_id`,
            [id]
          ),
          "USERNAME_CANCELLATION_FAILED"
        );

        requireOne(
          await client.query(
            `INSERT INTO
               public.paisarule_owner_rejection_outbox (
                 registration_intent_id,
                 delivery_status
               )
             VALUES ($1,'NOT_SENT')
             RETURNING registration_intent_id`,
            [id]
          ),
          "REJECTION_QUEUE_INSERT_FAILED"
        );
      }

      await automaticHistory.recordQueued(client,{
        registrationIntentId:id,
        decision,
        actorId:reviewerId
      });

      // Exactly one COMMIT for decision + queue + history.
      await client.query("COMMIT");
      active = false;

      return Object.freeze({
        success: true,
        status: decision,
        registrationIntentId,
        reviewedAt: updated.reviewed_at,
        reviewedBy: updated.reviewed_by,
        deliveryStatus: "QUEUED"
      });

    } catch {

      discard = true;

      if (active) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // Discard connection on uncertain outcome.
        }
      }

      // Never leak SQL parameters or setup tokens.
      // Never retry an uncertain COMMIT here.
      throw Error(
        "ATOMIC_REVIEW_FAILED_OR_UNCONFIRMED"
      );

    } finally {

      if (discard) client.release(true);
      else client.release();
    }
  }

  return Object.freeze({

    review: input => execute(input, false),

    reviewAutomatically: input =>
      execute(input, true)
  });
}

module.exports = Object.freeze({
  createAtomicRegistrationReviewRepository
});