"use strict";

// PAISARULE_C_ADMIN_R20_F2
// Internal activation only. No HTTP route.
// Authority must be verified server-side.

function createCloudAdminActivation(pool, options = {}) {
  if (!pool || typeof pool.connect !== "function") {
    throw new Error("ADMIN_POOL_REQUIRED");
  }
  if (typeof options.verifyActivationAuthority !== "function") {
    throw new Error("TRUSTED_AUTHORITY_REQUIRED");
  }

  async function activate() {
    let identity;
    try {
      identity = await options.verifyActivationAuthority();
    } catch {
      return { success: false, error: "AUTH_DENIED" };
    }
    if (!identity || identity.authorized !== true ||
        identity.role !== "MASTER_ADMIN" ||
        typeof identity.adminId !== "string" ||
        !/^[A-Za-z0-9._:@-]{3,128}$/.test(identity.adminId)) {
      return { success: false, error: "AUTH_DENIED" };
    }

    let client;
    let started = false; let external = false;
    try {
      external = options.transactionClient != null; client = external ? options.transactionClient : await pool.connect();
      if (!client || typeof client.query !== "function" ||
          (!external && typeof client.release !== "function")) {
        throw new Error("INVALID_DB_CLIENT");
      }
      if (!external) await client.query("BEGIN");
      started = !external;
      const result = await client.query(
        `UPDATE paisarule_admin.admins a
         SET enabled = TRUE
         WHERE a.admin_id = $1
           AND a.role = 'MASTER_ADMIN'
           AND a.enabled = FALSE
           AND EXISTS (
             SELECT 1 FROM paisarule_admin.pin_credentials p
             WHERE p.admin_id = a.admin_id
           )
           AND EXISTS (
             SELECT 1
             FROM paisarule_admin.admin_emails e
             WHERE e.admin_id = a.admin_id
               AND e.verified_at IS NOT NULL
           )
         RETURNING a.admin_id`,
        [identity.adminId]
      );
      if (!result || result.rowCount !== 1 ||
          !Array.isArray(result.rows) ||
          result.rows.length !== 1 ||
          result.rows[0].admin_id !== identity.adminId) {
        throw new Error("ACTIVATION_NOT_ELIGIBLE");
      }
      if (!external) await client.query("COMMIT");
      if (!external) started = false;
      if (external) {
        // Success is provisional until the outer transaction commits.
        return { success: true, adminId: identity.adminId, enabled: true, pendingCommit: true };
      }
      return { success: true, adminId: identity.adminId, enabled: true };
    } catch {
      if (client && started) {
        try { await client.query("ROLLBACK"); } catch {}
      }
      return { success: false, error: "ACTIVATION_FAILED" };
    } finally {
      if (!external && client && typeof client.release === "function") {
        client.release();
      }
    }
  }
  return { activate };
}

module.exports = { createCloudAdminActivation };