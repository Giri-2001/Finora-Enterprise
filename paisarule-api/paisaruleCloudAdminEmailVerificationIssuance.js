"use strict";
// PAISARULE_C_ADMIN_R33_A
// Initial email ownership OTP issuance only.
// No HTTP endpoint, no email sending, no automatic activation.
const crypto = require("node:crypto");
const {createCloudAdminEmailVerification} = require("./paisaruleCloudAdminEmailVerification");
const ADMIN = /^[A-Za-z0-9._:@-]{3,128}$/;
function createCloudAdminEmailVerificationIssuance(pool, secret, options = {}) {
  if (!pool || typeof pool.connect !== "function") throw Error("POOL_REQUIRED");
  if (!Buffer.isBuffer(secret) || secret.length < 32) throw Error("SECRET_REQUIRED");
  if (typeof options.authorizeBootstrap !== "function") throw Error("AUTHORITY_REQUIRED");
  const digest = createCloudAdminEmailVerification(pool, secret).digest;
  async function issue() {
    let identity;
    try { identity = await options.authorizeBootstrap(); }
    catch { return {success:false,error:"BOOTSTRAP_DENIED"}; }
    if (!identity || identity.authorized !== true || identity.role !== "MASTER_ADMIN" ||
        typeof identity.adminId !== "string" || !ADMIN.test(identity.adminId)) {
      return {success:false,error:"BOOTSTRAP_DENIED"};
    }
    let client, started = false; const external = options.transactionClient != null;
    try {
      client = external ? options.transactionClient : await pool.connect();
      if (!client || typeof client.query !== "function" || (!external && typeof client.release !== "function")) throw Error("DB_CLIENT_INVALID");
      if (!external) await client.query("BEGIN");
      started = !external;
      const found = await client.query(
        "SELECT e.email FROM paisarule_admin.admin_emails e " +
        "JOIN paisarule_admin.admins a ON a.admin_id = e.admin_id " +
        "WHERE e.admin_id = $1 AND e.verified_at IS NULL " +
        "AND a.enabled = FALSE AND a.role = 'MASTER_ADMIN' " +
        "AND EXISTS (SELECT 1 FROM paisarule_admin.pin_credentials p " +
        "WHERE p.admin_id = a.admin_id) FOR UPDATE OF e",
        [identity.adminId]
      );
      if (!found || found.rowCount !== 1 || !Array.isArray(found.rows) ||
          found.rows.length !== 1 || typeof found.rows[0].email !== "string") throw Error("EMAIL_NOT_ELIGIBLE");
      const email = found.rows[0].email;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw Error("EMAIL_INVALID");
      const limits = await client.query(
        "SELECT COUNT(*)::integer AS attempts, " +
        "COALESCE(BOOL_OR(created_at > NOW() - INTERVAL '60 seconds'), FALSE) AS cooling " +
        "FROM paisarule_admin.email_verification_challenges " +
        "WHERE admin_id = $1 AND created_at > NOW() - INTERVAL '1 hour'",
        [identity.adminId]
      );
      if (!limits || !Array.isArray(limits.rows) || limits.rows.length !== 1) throw Error("LIMIT_CHECK_FAILED");
      const attempts = Number(limits.rows[0].attempts);
      if (!Number.isSafeInteger(attempts) || attempts < 0 || attempts >= 5 ||
          limits.rows[0].cooling !== false) throw Error("RATE_LIMITED");
      const challengeId = crypto.randomUUID();
      const otpCode = String(crypto.randomInt(0,1000000)).padStart(6,"0");
      const otpHash = digest(challengeId, otpCode);
      await client.query(
        "UPDATE paisarule_admin.email_verification_challenges " +
        "SET consumed_at = NOW() WHERE admin_id = $1 " +
        "AND verified_at IS NULL AND consumed_at IS NULL",
        [identity.adminId]
      );
      const saved = await client.query(
        "INSERT INTO paisarule_admin.email_verification_challenges " +
        "(challenge_id,admin_id,email,otp_hash,expires_at) " +
        "VALUES ($1,$2,$3,$4,NOW() + INTERVAL '5 minutes') " +
        "RETURNING challenge_id",
        [challengeId,identity.adminId,email,otpHash]
      );
      if (!saved || saved.rowCount !== 1 || !Array.isArray(saved.rows) ||
          saved.rows.length !== 1 || String(saved.rows[0].challenge_id) !== challengeId) throw Error("CHALLENGE_INSERT_FAILED");
      if (!external) await client.query("COMMIT");
      started = false;
      // Sensitive payload for trusted delivery orchestration only.
      // Never return delivery to a browser, APK, EXE or application log.
      return {success:true,challengeId,delivery:{email,otpCode},...(external ? {pendingCommit:true} : {})};
    } catch {
      if (client && started) { try { await client.query("ROLLBACK"); } catch {} }
      return {success:false,error:"ENROLLMENT_OTP_ISSUANCE_FAILED"};
    } finally {
      if (!external && client && typeof client.release === "function") { try { client.release(); } catch {} }
    }
  }
  return Object.freeze({issue});
}
module.exports = {createCloudAdminEmailVerificationIssuance};