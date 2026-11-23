"use strict";
// PAISARULE_C_ADMIN_R34_A
// Internal email enrollment OTP delivery only.
// Disabled by default. No HTTP endpoint.
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function createCloudAdminEnrollmentOtpDelivery(options = {}) {
  const {pool, issuance, bridge, claim, enabled = false} = options;
  if (!pool || typeof pool.connect !== "function") throw Error("POOL_REQUIRED");
  if (!issuance || typeof issuance.issue !== "function") throw Error("ISSUANCE_REQUIRED");
  if (!bridge || typeof bridge.deliver !== "function") throw Error("DELIVERY_REQUIRED");
  if (!claim || typeof claim.claim !== "function") throw Error("TRUSTED_DELIVERY_CLAIM_REQUIRED");
  async function recordStatus(id, status) {
    let client;
    let started = false;
    try {
      client = await pool.connect();
      if (!client || typeof client.query !== "function" ||
          typeof client.release !== "function") throw Error("DB_CLIENT_INVALID");
      await client.query("BEGIN");
      started = true;
      const result = await client.query(
        "UPDATE paisarule_admin.email_verification_challenges " +
        "SET delivery_status = $2 " +
        "WHERE challenge_id = $1 " +
        "AND delivery_status = 'DELIVERY_CLAIMED' " +
        "AND verified_at IS NULL " +
        "AND consumed_at IS NULL " +
        "AND expires_at > NOW() " +
        "RETURNING challenge_id",
        [id, status]
      );
      if (!result || result.rowCount !== 1 ||
          !Array.isArray(result.rows) || result.rows.length !== 1 ||
          String(result.rows[0].challenge_id).toLowerCase() !== id.toLowerCase()) {
        throw Error("STATUS_UPDATE_FAILED");
      }
      await client.query("COMMIT");
      started = false;
      return true;
    } catch {
      if (client && started) {
        try { await client.query("ROLLBACK"); } catch {}
      }
      return false;
    } finally {
      if (client && typeof client.release === "function") {
        try { client.release(); } catch {}
      }
    }
  }
  async function issueAndDeliver() {
    if (enabled !== true) {
      return {success:false,error:"DELIVERY_DISABLED"};
    }
    let issued;
    try { issued = await issuance.issue(); }
    catch { return {success:false,error:"ISSUANCE_FAILED"}; }
    if (issued && issued.pendingCommit === true) return {success:false,error:"ISSUANCE_NOT_COMMITTED"};
    if (!issued || issued.success !== true ||
        typeof issued.challengeId !== "string" ||
        !UUID.test(issued.challengeId) || !issued.delivery ||
        typeof issued.delivery.email !== "string" ||
        typeof issued.delivery.otpCode !== "string" ||
        !/^[0-9]{6}$/.test(issued.delivery.otpCode)) {
      return {success:false,error:"ISSUANCE_FAILED"};
    }
    let ownership;
    try { ownership = await claim.claim({challengeId:issued.challengeId}); }
    catch { return {success:false,error:"DELIVERY_CLAIM_NOT_CONFIRMED"}; }
    if (!ownership || ownership.success !== true || ownership.claimed !== true ||
        typeof ownership.challengeId !== "string" ||
        ownership.challengeId.toLowerCase() !== issued.challengeId.toLowerCase()) {
      return {success:false,error:"DELIVERY_CLAIM_NOT_CONFIRMED"};
    }
    let accepted = false;
    try {
      const receipt = await bridge.deliver({
        email: issued.delivery.email,
        otpCode: issued.delivery.otpCode,
        verified: true
      });
      accepted = Boolean(receipt && receipt.success === true);
    } catch { accepted = false; }
    const status = accepted
      ? "PROVIDER_ACCEPTED" : "DELIVERY_UNCERTAIN";
    const recorded = await recordStatus(issued.challengeId, status);
    if (!accepted || !recorded) {
      return {success:false,error:"DELIVERY_NOT_CONFIRMED"};
    }
    return {success:true,challengeId:issued.challengeId};
  }
  return Object.freeze({issueAndDeliver});
}
module.exports = {createCloudAdminEnrollmentOtpDelivery};