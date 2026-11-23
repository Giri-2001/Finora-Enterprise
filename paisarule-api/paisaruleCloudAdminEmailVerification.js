"use strict";

// PAISARULE_C_ADMIN_R32_B1
// Initial email ownership verification only.
// Separate HMAC domain from Login OTP.
// No HTTP route or email delivery.

const crypto = require("node:crypto");
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const OTP = /^[0-9]{6}$/;

function createCloudAdminEmailVerification(pool, secret) {
  if (!pool || typeof pool.connect !== "function") {
    throw Error("DATABASE_POOL_REQUIRED");
  }
  if (!Buffer.isBuffer(secret) || secret.length < 32) {
    throw Error("STRONG_EMAIL_OTP_SECRET_REQUIRED");
  }

  function digest(id, otp) {
    if (typeof id !== "string" || !UUID.test(id) ||
        typeof otp !== "string" || !OTP.test(otp)) {
      throw Error("INVALID_DIGEST_INPUT");
    }
    return crypto.createHmac("sha256", secret)
      .update("PAISARULE_ADMIN_EMAIL_ENROLLMENT_V1:")
      .update(id.toLowerCase())
      .update(":")
      .update(otp)
      .digest("hex");
  }

  async function verify(input) {
    if (!input || typeof input.challengeId !== "string" ||
        !UUID.test(input.challengeId) ||
        typeof input.otp !== "string" || !OTP.test(input.otp)) {
      return {success:false,error:"INVALID_INPUT"};
    }

    const id = input.challengeId.toLowerCase();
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
        "SELECT c.admin_id, c.email, c.otp_hash " +
        "FROM paisarule_admin.email_verification_challenges c " +
        "JOIN paisarule_admin.admin_emails e ON e.admin_id = c.admin_id " +
        "JOIN paisarule_admin.admins a ON a.admin_id = c.admin_id " +
        "WHERE c.challenge_id = $1 AND c.email = e.email " +
        "AND e.verified_at IS NULL " +
        "AND a.enabled = FALSE AND a.role = 'MASTER_ADMIN' " +
        "AND c.delivery_status = 'PROVIDER_ACCEPTED' " +
        "AND c.expires_at > NOW() " +
        "AND c.verified_at IS NULL AND c.consumed_at IS NULL " +
        "AND c.failed_attempts < 5 FOR UPDATE OF c, e",
        [id]
      );

      if (!found || found.rowCount !== 1 ||
          !Array.isArray(found.rows) || found.rows.length !== 1) {
        throw Error("CHALLENGE_NOT_ELIGIBLE");
      }

      const row = found.rows[0];
      const stored = String(row.otp_hash || "").trim();
      const expected = digest(id, input.otp);
      const matched = /^[0-9a-f]{64}$/.test(stored) &&
        crypto.timingSafeEqual(
          Buffer.from(stored, "hex"),
          Buffer.from(expected, "hex")
        );

      if (!matched) {
        await client.query(
          "UPDATE paisarule_admin.email_verification_challenges " +
          "SET failed_attempts = LEAST(failed_attempts + 1, 5) " +
          "WHERE challenge_id = $1 AND failed_attempts < 5",
          [id]
        );
        await client.query("COMMIT");
        started = false;
        return {success:false,error:"OTP_NOT_VALID"};
      }

      const claim = await client.query(
        "UPDATE paisarule_admin.email_verification_challenges " +
        "SET verified_at = NOW(), consumed_at = NOW() " +
        "WHERE challenge_id = $1 " +
        "AND delivery_status = 'PROVIDER_ACCEPTED' " +
        "AND expires_at > NOW() " +
        "AND verified_at IS NULL AND consumed_at IS NULL " +
        "AND failed_attempts < 5 RETURNING admin_id",
        [id]
      );

      if (!claim || claim.rowCount !== 1 ||
          !Array.isArray(claim.rows) || claim.rows.length !== 1 ||
          claim.rows[0].admin_id !== row.admin_id) {
        throw Error("CHALLENGE_CLAIM_FAILED");
      }

      const updated = await client.query(
        "UPDATE paisarule_admin.admin_emails " +
        "SET verified_at = NOW(), updated_at = NOW() " +
        "WHERE admin_id = $1 AND email = $2 " +
        "AND verified_at IS NULL RETURNING admin_id",
        [row.admin_id, row.email]
      );

      if (!updated || updated.rowCount !== 1 ||
          !Array.isArray(updated.rows) || updated.rows.length !== 1 ||
          updated.rows[0].admin_id !== row.admin_id) {
        throw Error("ADMIN_EMAIL_UPDATE_FAILED");
      }

      await client.query("COMMIT");
      started = false;
      return {success:true,emailVerified:true};

    } catch {
      if (client && started) {
        try { await client.query("ROLLBACK"); } catch {}
      }
      return {success:false,error:"EMAIL_VERIFICATION_FAILED"};
    } finally {
      if (client && typeof client.release === "function") {
        try { client.release(); } catch {}
      }
    }
  }

  return Object.freeze({verify, digest});
}

module.exports = {createCloudAdminEmailVerification};