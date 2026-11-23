"use strict";
// PAISARULE_C_ADMIN_R30_B1
// Internal atomic OTP verification and proof issuance.
// No HTTP endpoint. No delivery. No production execution.
const crypto = require("node:crypto");
const {createCloudAdminOtpVerify} = require("./paisaruleCloudAdminOtpVerify");
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const OTP = /^[0-9]{6}$/;
function createCloudAdminOtpProof(pool, secret) {
  if (!pool || typeof pool.connect !== "function") throw Error("POOL_REQUIRED");
  if (!Buffer.isBuffer(secret) || secret.length < 32) throw Error("OTP_SECRET_REQUIRED");
  const digestOtp = createCloudAdminOtpVerify(pool, secret).digest;
  async function verifyAndIssue(input) {
    if (!input || typeof input.challengeId !== "string" || !UUID.test(input.challengeId) || typeof input.otp !== "string" || !OTP.test(input.otp)) return {success:false,error:"INVALID_INPUT"};
    const id = input.challengeId.toLowerCase();
    let client, started = false;
    try {
      client = await pool.connect();
      if (!client || typeof client.query !== "function" || typeof client.release !== "function") throw Error("INVALID_DB_CLIENT");
      await client.query("BEGIN");
      started = true;
      const found = await client.query(
        "SELECT c.admin_id, c.otp_hash FROM paisarule_admin.otp_challenges c " +
        "JOIN paisarule_admin.admins a ON a.admin_id = c.admin_id " +
        "JOIN paisarule_admin.admin_emails e ON e.admin_id = a.admin_id " +
        "WHERE c.challenge_id = $1 AND c.channel = 'EMAIL' " +
        "AND c.delivery_status = 'PROVIDER_ACCEPTED' " +
        "AND c.expires_at > NOW() AND c.verified_at IS NULL " +
        "AND c.consumed_at IS NULL AND c.failed_attempts < 5 " +
        "AND a.enabled = TRUE AND a.role = 'MASTER_ADMIN' " +
        "AND e.verified_at IS NOT NULL FOR UPDATE OF c", [id]);
      if (!found || found.rowCount !== 1 || !Array.isArray(found.rows) || found.rows.length !== 1) throw Error("CHALLENGE_NOT_ELIGIBLE");
      const row = found.rows[0];
      if (typeof row.admin_id !== "string" || !/^[A-Za-z0-9._:@-]{3,128}$/.test(row.admin_id)) throw Error("ADMIN_NOT_VALID");
      const stored = String(row.otp_hash || "").trim();
      const expected = digestOtp(id, input.otp);
      const match = /^[0-9a-f]{64}$/.test(stored) && crypto.timingSafeEqual(Buffer.from(stored,"hex"),Buffer.from(expected,"hex"));
      if (!match) {
        await client.query("UPDATE paisarule_admin.otp_challenges SET failed_attempts = LEAST(failed_attempts + 1, 5) WHERE challenge_id = $1 AND failed_attempts < 5", [id]);
        await client.query("COMMIT");
        started = false;
        return {success:false,error:"OTP_NOT_VALID"};
      }
      const claimed = await client.query(
        "UPDATE paisarule_admin.otp_challenges SET verified_at = NOW(), consumed_at = NOW() " +
        "WHERE challenge_id = $1 AND delivery_status = 'PROVIDER_ACCEPTED' " +
        "AND expires_at > NOW() AND verified_at IS NULL AND consumed_at IS NULL " +
        "AND failed_attempts < 5 RETURNING admin_id", [id]);
      if (!claimed || claimed.rowCount !== 1 || !Array.isArray(claimed.rows) || claimed.rows.length !== 1 || claimed.rows[0].admin_id !== row.admin_id) throw Error("CLAIM_FAILED");
      const proof = crypto.randomBytes(32).toString("hex");
      const proofHash = crypto.createHash("sha256").update(proof,"utf8").digest("hex");
      const saved = await client.query(
        "INSERT INTO paisarule_admin.identity_proofs " +
        "(proof_hash, admin_id, verified_at, expires_at) " +
        "VALUES ($1, $2, NOW(), NOW() + INTERVAL '2 minutes') " +
        "ON CONFLICT DO NOTHING RETURNING proof_hash", [proofHash,row.admin_id]);
      if (!saved || saved.rowCount !== 1 || !Array.isArray(saved.rows) || saved.rows.length !== 1 || saved.rows[0].proof_hash !== proofHash) throw Error("PROOF_INSERT_FAILED");
      await client.query("COMMIT");
      started = false;
      return {success:true,identityProof:proof};
    } catch {
      if (client && started) { try { await client.query("ROLLBACK"); } catch {} }
      return {success:false,error:"OTP_PROOF_NOT_COMMITTED"};
    } finally {
      if (client && typeof client.release === "function") client.release();
    }
  }
  return Object.freeze({verifyAndIssue});
}
module.exports = {createCloudAdminOtpProof};