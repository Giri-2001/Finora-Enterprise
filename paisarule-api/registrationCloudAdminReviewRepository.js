"use strict";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const REVIEWER =
  /^[A-Za-z0-9._:@-]{3,100}$/;

function createCloudRegistrationReviewRepository({
  databaseName,
  databaseRole
} = {}) {
  if (
    typeof databaseName !== "string" ||
    !databaseName.trim() ||
    databaseName.length > 128 ||
    typeof databaseRole !== "string" ||
    !databaseRole.trim() ||
    databaseRole.length > 128
  ) {
    throw Error("CLOUD_REVIEW_DATABASE_IDENTITY_REQUIRED");
  }

  return async function review({
    pool,
    authorized,
    registrationIntentId,
    decision,
    reviewerId,
    reason
  }) {
    if (authorized !== true) {
      throw Error("ADMIN_AUTHORIZATION_REQUIRED");
    }

    if (!pool || typeof pool.connect !== "function") {
      throw Error("DATABASE_POOL_REQUIRED");
    }

    if (
      typeof registrationIntentId !== "string" ||
      !UUID.test(registrationIntentId) ||
      !["APPROVED", "REJECTED"].includes(decision) ||
      typeof reviewerId !== "string" ||
      !REVIEWER.test(reviewerId)
    ) {
      throw Error("INVALID_REVIEW_REQUEST");
    }

    const declineReason =
      typeof reason === "string" ? reason.trim() : "";

    if (
      decision === "REJECTED" &&
      (declineReason.length < 10 ||
       declineReason.length > 500)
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

    const client = await pool.connect();

    let active = false;
    let destroy = false;

    try {
      await client.query("BEGIN");
      active = true;

      const identity = await client.query(`
        SELECT
          current_database() AS database_name,
          current_user AS database_role,
          current_setting('transaction_read_only')
            AS transaction_read_only
      `);

      if (
        identity.rows.length !== 1 ||
        identity.rows[0].database_name !== databaseName ||
        identity.rows[0].database_role !== databaseRole ||
        identity.rows[0].transaction_read_only !== "off"
      ) {
        throw Error("CLOUD_REVIEW_DATABASE_IDENTITY_MISMATCH");
      }

      await client.query(
        "SET LOCAL lock_timeout = '5s'"
      );

      await client.query(
        "SET LOCAL statement_timeout = '10s'"
      );

      const selected = await client.query(
        `SELECT registration_intent_id, approval_status
         FROM public.paisarule_registration_applications
         WHERE registration_intent_id = $1
         FOR UPDATE`,
        [registrationIntentId]
      );

      if (selected.rows.length !== 1) {
        await client.query("ROLLBACK");
        active = false;

        return {
          success: false,
          status: "NOT_FOUND"
        };
      }

      if (selected.rows[0].approval_status !== "PENDING") {
        await client.query("ROLLBACK");
        active = false;

        return {
          success: false,
          status: "ALREADY_REVIEWED"
        };
      }

      const updated = await client.query(
        `UPDATE public.paisarule_registration_applications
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
          decision === "REJECTED"
            ? declineReason
            : null
        ]
      );

      if (
        updated.rows.length !== 1 ||
        updated.rows[0].approval_status !== decision ||
        String(updated.rows[0].registration_intent_id)
          .toLowerCase() !== registrationIntentId.toLowerCase()
      ) {
        throw Error("REVIEW_UPDATE_CONFLICT");
      }

      await client.query("COMMIT");
      active = false;

      return {
        success: true,
        status: decision,
        registrationIntentId,
        reviewedAt: updated.rows[0].reviewed_at,
        reviewedBy: updated.rows[0].reviewed_by
      };

    } catch (error) {
      // Never automatically retry an uncertain COMMIT.
      destroy = true;

      if (active) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // Discard the connection.
        }
      }

      throw error;

    } finally {
      if (destroy) client.release(true);
      else client.release();
    }
  };
}

module.exports = Object.freeze({
  createCloudRegistrationReviewRepository
});