"use strict";

// PAISARULE C5-T2-R13-B
// Database transaction foundation ONLY.
// No HTTP route, emails or production access.
// Caller must independently authenticate and authorize Admin.

const {
  assertIsolatedRegistrationReviewClient
} = require("./registrationAdminReviewIsolationGuard");
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const REVIEWER =
  /^[A-Za-z0-9._:@-]{3,100}$/;

async function reviewRegistrationApplication({
  pool,
  authorized,
  registrationIntentId,
  decision,
  reviewerId,
  reason
}) {
  if (authorized !== true) {
    throw new Error("ADMIN_AUTHORIZATION_REQUIRED");
  }

  if (!pool || typeof pool.connect !== "function") {
    throw new Error("DATABASE_POOL_REQUIRED");
  }

  if (
    typeof registrationIntentId !== "string" ||
    !UUID.test(registrationIntentId)
  ) {
    throw new Error("INVALID_REGISTRATION_INTENT_ID");
  }

  if (decision !== "APPROVED" && decision !== "REJECTED") {
    throw new Error("INVALID_REVIEW_DECISION");
  }

  if (
    typeof reviewerId !== "string" ||
    !REVIEWER.test(reviewerId)
  ) {
    throw new Error("INVALID_REVIEWER_ID");
  }

  const declineReason =
    typeof reason === "string" ? reason.trim() : "";

  if (
    decision === "REJECTED" &&
    (declineReason.length < 10 ||
     declineReason.length > 500)
  ) {
    throw new Error("REJECTION_REASON_REQUIRED");
  }

  if (decision === "APPROVED" && declineReason.length > 0) {
    throw new Error("APPROVAL_REASON_NOT_ALLOWED");
  }

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    // PAISARULE C5-T2-R13-J4-B:
    // Verify this SAME PostgreSQL connection before row locking.
    // Failure must roll back before SELECT FOR UPDATE or UPDATE.
    await assertIsolatedRegistrationReviewClient(client);

    // Locks this application row until COMMIT/ROLLBACK.
    // Concurrent decisions cannot both win.
    const selected = await client.query(
      `SELECT registration_intent_id, approval_status
       FROM paisarule_registration_applications
       WHERE registration_intent_id = $1
       FOR UPDATE`,
      [registrationIntentId]
    );

    if (selected.rows.length !== 1) {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return { success: false, status: "NOT_FOUND" };
    }

    if (selected.rows[0].approval_status !== "PENDING") {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return {
        success: false,
        status: "ALREADY_REVIEWED"
      };
    }

    const updated = await client.query(
      `UPDATE paisarule_registration_applications
       SET approval_status = $2,
           reviewed_at = NOW(),
           reviewed_by = $3,
           decline_reason = $4,
           updated_at = NOW()
       WHERE registration_intent_id = $1
         AND approval_status = 'PENDING'
       RETURNING registration_intent_id,
                 approval_status,
                 reviewed_at,
                 reviewed_by`,
      [
        registrationIntentId,
        decision,
        reviewerId,
        decision === "REJECTED" ? declineReason : null
      ]
    );

    if (updated.rows.length !== 1) {
      throw new Error("REVIEW_UPDATE_CONFLICT");
    }

    await client.query("COMMIT");
    transactionStarted = false;

    const row = updated.rows[0];

    return {
      success: true,
      status: row.approval_status,
      registrationIntentId: row.registration_intent_id,
      reviewedAt: row.reviewed_at,
      reviewedBy: row.reviewed_by
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Preserve the original error.
      }
    }
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  reviewRegistrationApplication
};