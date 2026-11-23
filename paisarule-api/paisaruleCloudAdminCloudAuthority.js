"use strict";

/*
 * PAISARULE D130
 * Cloud Master Admin DB Authority.
 *
 * Reuses the existing Local Runtime authorization SQL.
 * No database operations at module import time.
 * No production route registration.
 */

const ADMIN_ID = "paisarule-master-admin";
const ADMIN_ROLE = "MASTER_ADMIN";

const ADMIN_STATE_SQL = `SELECT a.role,
              a.enabled,
              e.verified_at IS NOT NULL AS verified,
              EXISTS (
                SELECT 1
                FROM paisarule_admin.pin_credentials p
                WHERE p.admin_id = a.admin_id
              ) AS pin_present
       FROM paisarule_admin.admins a
       JOIN paisarule_admin.admin_emails e
         ON e.admin_id = a.admin_id
       WHERE a.admin_id = $1
         AND e.email = $2`;

function createCloudAdminCloudAuthority(options = {}) {
  if (options.enabled !== true) {
    return async function disabled() {
      throw Error("CLOUD_ADMIN_AUTHORITY_DISABLED");
    };
  }

  const { pool, allowedEmail } = options;

  if (
    !pool ||
    typeof pool.query !== "function" ||
    typeof allowedEmail !== "string" ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(allowedEmail) ||
    allowedEmail !== allowedEmail.toLowerCase()
  ) {
    throw Error("CLOUD_ADMIN_AUTHORITY_CONFIG_INVALID");
  }

  return async function authorizeAdmin() {
    let result;

    try {
      result = await pool.query(
        ADMIN_STATE_SQL,
        [ADMIN_ID, allowedEmail]
      );
    } catch {
      throw Error("CLOUD_ADMIN_AUTHORITY_UNAVAILABLE");
    }

    const row = result?.rows?.[0];

    if (
      result?.rowCount !== 1 ||
      !Array.isArray(result.rows) ||
      result.rows.length !== 1 ||
      !row ||
      row.role !== ADMIN_ROLE ||
      row.enabled !== true ||
      row.verified !== true ||
      row.pin_present !== true
    ) {
      throw Error("MASTER_ADMIN_NOT_AUTHORIZED");
    }

    return Object.freeze({
      authorized: true,
      role: ADMIN_ROLE,
      adminId: ADMIN_ID
    });
  };
}

module.exports = Object.freeze({
  createCloudAdminCloudAuthority
});