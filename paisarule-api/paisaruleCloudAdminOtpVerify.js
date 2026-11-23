"use strict";

// PAISARULE_C_ADMIN_R24_A
// Internal OTP verification. No HTTP endpoint.
// No email delivery. No identity proof issuance.

const crypto = require("node:crypto");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OTP = /^[0-9]{6}$/;

function createCloudAdminOtpVerify(pool, secret) {
  if (!pool || typeof pool.connect !== "function") {
    throw new Error("DATABASE_POOL_REQUIRED");
  }
  if (!Buffer.isBuffer(secret) || secret.length < 32) {
    throw new Error("OTP_HMAC_SECRET_REQUIRED");
  }

  function digest(challengeId, otp) {
    return crypto.createHmac("sha256", secret)
      .update("PAISARULE_ADMIN_EMAIL_OTP_V1")
      .update(":")
      .update(challengeId.toLowerCase())
      .update(":")
      .update(otp)
      .digest("hex");
  }

  async function verify(input) {
    if (!input || typeof input.challengeId !== "string" ||
        !UUID.test(input.challengeId) ||
        typeof input.otp !== "string" || !OTP.test(input.otp)) {
      return { success: false, error: "INVALID_OTP_INPUT" };
    }

    let client;
    let started = false;
    try {
      client = await pool.connect();
      await client.query("BEGIN");
      started = true;

      const found = await client.query(
        `SELECT challenge_id, otp_hash, failed_attempts
         FROM paisarule_admin.otp_challenges
         WHERE challenge_id = $1
           AND channel = 'EMAIL'
           AND delivery_status = 'PROVIDER_ACCEPTED'
           AND expires_at > NOW()
           AND verified_at IS NULL
           AND consumed_at IS NULL
           AND failed_attempts < 5
         FOR UPDATE`,
        [input.challengeId.toLowerCase()]
      );

      if (!found || found.rowCount !== 1 ||
          !Array.isArray(found.rows) || found.rows.length !== 1) {
        await client.query("ROLLBACK");
        started = false;
        return { success: false, error: "OTP_NOT_VALID" };
      }

      const row = found.rows[0];
      const expected = digest(input.challengeId, input.otp);
      const stored = String(row.otp_hash || "").trim();
      const goodHash = /^[0-9a-f]{64}$/.test(stored);
      const matches = goodHash && crypto.timingSafeEqual(
        Buffer.from(expected, "hex"),
        Buffer.from(stored, "hex")
      );

      if (!matches) {
        await client.query(
          `UPDATE paisarule_admin.otp_challenges
           SET failed_attempts = LEAST(failed_attempts + 1, 5)
           WHERE challenge_id = $1`,
          [input.challengeId.toLowerCase()]
        );
        await client.query("COMMIT");
        started = false;
        return { success: false, error: "OTP_NOT_VALID" };
      }

      const updated = await client.query(
        `UPDATE paisarule_admin.otp_challenges
         SET verified_at = NOW()
         WHERE challenge_id = $1
           AND verified_at IS NULL
           AND consumed_at IS NULL
           AND delivery_status = 'PROVIDER_ACCEPTED'
           AND expires_at > NOW()
         RETURNING admin_id`,
        [input.challengeId.toLowerCase()]
      );

      if (!updated || updated.rowCount !== 1 ||
          !updated.rows || updated.rows.length !== 1) {
        throw new Error("OTP_CONFIRMATION_FAILED");
      }

      await client.query("COMMIT");
      started = false;
      return { success: true,
        adminId: updated.rows[0].admin_id };
    } catch {
      if (client && started) {
        try { await client.query("ROLLBACK"); } catch {}
      }
      return { success: false, error: "OTP_VERIFICATION_FAILED" };
    } finally {
      if (client && typeof client.release === "function") {
        client.release();
      }
    }
  }

  return { verify, digest };
}

module.exports = { createCloudAdminOtpVerify };