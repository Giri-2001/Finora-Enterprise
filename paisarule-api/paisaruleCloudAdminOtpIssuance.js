"use strict";

// PAISARULE_C_ADMIN_R28_A_F1
// Internal LOGIN OTP issuance only.
// No HTTP endpoint. No email delivery.

const crypto = require("node:crypto");
const { createCloudAdminOtpVerify } = require("./paisaruleCloudAdminOtpVerify");

function createCloudAdminOtpIssuance(pool, secret, options = {}) {
  if (!pool || typeof pool.connect !== "function") {
    throw Error("DATABASE_POOL_REQUIRED");
  }
  if (!Buffer.isBuffer(secret) || secret.length < 32) {
    throw Error("STRONG_OTP_SECRET_REQUIRED");
  }
  if (typeof options.authorizeAdmin !== "function") {
    throw Error("TRUSTED_ADMIN_AUTHORITY_REQUIRED");
  }

  const digest = createCloudAdminOtpVerify(pool, secret).digest;

  async function issue() {
    let identity;

    try {
      identity = await options.authorizeAdmin();
    } catch {
      return { success: false, error: "ISSUANCE_DENIED" };
    }

    if (!identity || identity.authorized !== true ||
        identity.role !== "MASTER_ADMIN" ||
        typeof identity.adminId !== "string" ||
        !/^[A-Za-z0-9._:@-]{3,128}$/.test(identity.adminId)) {
      return { success: false, error: "ISSUANCE_DENIED" };
    }

    let client;
    let started = false;

    try {
      client = await pool.connect();
      if (!client || typeof client.query !== "function" ||
          typeof client.release !== "function") {
        throw Error("INVALID_DATABASE_CLIENT");
      }

      await client.query("BEGIN");
      started = true;

      const found = await client.query(
        "SELECT e.email FROM paisarule_admin.admin_emails e " +
        "JOIN paisarule_admin.admins a ON a.admin_id = e.admin_id " +
        "WHERE e.admin_id = $1 AND a.role = 'MASTER_ADMIN' " +
        "AND a.enabled = TRUE AND e.verified_at IS NOT NULL " +
        "FOR UPDATE OF e",
        [identity.adminId]
      );

      if (!found || found.rowCount !== 1 ||
          !Array.isArray(found.rows) || found.rows.length !== 1 ||
          typeof found.rows[0].email !== "string") {
        throw Error("VERIFIED_EMAIL_REQUIRED");
      }

      const email = found.rows[0].email;

      const limits = await client.query(
        "SELECT COUNT(*)::integer AS attempts, " +
        "COALESCE(BOOL_OR(created_at > NOW() - INTERVAL '60 seconds'), FALSE) AS cooling " +
        "FROM paisarule_admin.otp_challenges " +
        "WHERE admin_id = $1 AND channel = 'EMAIL' " +
        "AND created_at > NOW() - INTERVAL '1 hour'",
        [identity.adminId]
      );

      if (!limits || !Array.isArray(limits.rows) ||
          limits.rows.length !== 1) {
        throw Error("RATE_LIMIT_UNAVAILABLE");
      }

      const attempts = Number(limits.rows[0].attempts);
      if (!Number.isSafeInteger(attempts) ||
          attempts < 0 || attempts >= 5 ||
          limits.rows[0].cooling !== false) {
        throw Error("RATE_LIMIT_OR_COOLDOWN");
      }

      const challengeId = crypto.randomUUID();
      const otpCode = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
      const otpHash = digest(challengeId, otpCode);

      await client.query(
        "UPDATE paisarule_admin.otp_challenges " +
        "SET consumed_at = NOW() " +
        "WHERE admin_id = $1 AND channel = 'EMAIL' " +
        "AND verified_at IS NULL AND consumed_at IS NULL",
        [identity.adminId]
      );

      const inserted = await client.query(
        "INSERT INTO paisarule_admin.otp_challenges " +
        "(challenge_id, admin_id, channel, otp_hash, expires_at) " +
        "VALUES ($1, $2, 'EMAIL', $3, NOW() + INTERVAL '5 minutes') " +
        "RETURNING challenge_id",
        [challengeId, identity.adminId, otpHash]
      );

      if (!inserted || inserted.rowCount !== 1 ||
          !Array.isArray(inserted.rows) || inserted.rows.length !== 1 ||
          String(inserted.rows[0].challenge_id) !== challengeId) {
        throw Error("OTP_INSERT_FAILED");
      }

      await client.query("COMMIT");
      started = false;

      // Sensitive internal payload. Never expose over HTTP or logs.
      return { success: true, challengeId, delivery: { email, otpCode } };

    } catch {
      if (client && started) {
        try { await client.query("ROLLBACK"); } catch {}
      }
      return { success: false, error: "ISSUANCE_FAILED" };
    } finally {
      if (client && typeof client.release === "function") {
        client.release();
      }
    }
  }

  return Object.freeze({ issue });
}

module.exports = { createCloudAdminOtpIssuance };