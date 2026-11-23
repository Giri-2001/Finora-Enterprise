"use strict";
// PAISARULE C-ADMIN R58-E1
// Internal delivery claim only. No HTTP route or email sending.
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ADMIN = /^[A-Za-z0-9._:@-]{3,128}$/;
function createCloudAdminDeliveryClaim(options = {}) {
  const {pool, authorizeClaim, enabled = false} = options;
  if (!pool || typeof pool.connect !== "function") throw Error("POOL_REQUIRED");
  if (typeof authorizeClaim !== "function") throw Error("TRUSTED_CLAIM_AUTHORITY_REQUIRED");
  async function claim(input = {}) {
    if (enabled !== true) return {success:false,error:"CLAIM_DISABLED"};
    const id = input && input.challengeId;
    if (typeof id !== "string" || !UUID.test(id)) return {success:false,error:"INVALID_CHALLENGE_ID"};
    let authority;
    try { authority = await authorizeClaim(); }
    catch { return {success:false,error:"CLAIM_AUTHORITY_DENIED"}; }
    if (!authority || authority.authorized !== true || authority.role !== "MASTER_ADMIN" || typeof authority.adminId !== "string" || !ADMIN.test(authority.adminId)) return {success:false,error:"CLAIM_AUTHORITY_DENIED"};
    let client, started = false;
    try {
      client = await pool.connect();
      if (!client || typeof client.query !== "function" || typeof client.release !== "function") throw Error("DB_CLIENT_INVALID");
      await client.query("BEGIN");
      started = true;
      const result = await client.query(
        "UPDATE paisarule_admin.email_verification_challenges " +
        "SET delivery_status = 'DELIVERY_CLAIMED' " +
        "WHERE challenge_id = $1 AND admin_id = $2 " +
        "AND delivery_status = 'PENDING' " +
        "AND verified_at IS NULL AND consumed_at IS NULL " +
        "AND expires_at > NOW() RETURNING challenge_id",
        [id, authority.adminId]
      );
      if (!result || result.rowCount !== 1 || !Array.isArray(result.rows) || result.rows.length !== 1 || String(result.rows[0].challenge_id).toLowerCase() !== id.toLowerCase()) throw Error("CLAIM_NOT_ELIGIBLE");
      await client.query("COMMIT");
      started = false;
      return {success:true,challengeId:id,claimed:true};
    } catch {
      if (client && started) { try { await client.query("ROLLBACK"); } catch {} }
      return {success:false,error:"DELIVERY_CLAIM_NOT_CONFIRMED"};
    } finally {
      if (client && typeof client.release === "function") { try { client.release(); } catch {} }
    }
  }
  return Object.freeze({claim});
}
module.exports = {createCloudAdminDeliveryClaim};
