"use strict";

// PAISARULE_C_ADMIN_R26_A
// Internal trusted bootstrap only.
// No HTTP endpoint. No automatic verification.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function createCloudAdminEmailEnrollment(pool, options = {}) {
  if (!pool || typeof pool.connect !== "function") {
    throw Error("ADMIN_POOL_REQUIRED");
  }
  if (typeof options.authorizeBootstrap !== "function") {
    throw Error("TRUSTED_BOOTSTRAP_REQUIRED");
  }

  async function enroll(input = {}) {
    const email = typeof input.email === "string"
      ? input.email.trim().toLowerCase() : "";

    if (!EMAIL.test(email) || email.length > 254) {
      return { success: false, error: "INVALID_EMAIL" };
    }

    let identity;
    try {
      identity = await options.authorizeBootstrap();
    } catch {
      return { success: false, error: "BOOTSTRAP_DENIED" };
    }

    if (!identity || identity.authorized !== true ||
        identity.role !== "MASTER_ADMIN" ||
        typeof identity.adminId !== "string" ||
        !/^[A-Za-z0-9._:@-]{3,128}$/.test(identity.adminId)) {
      return { success: false, error: "BOOTSTRAP_DENIED" };
    }

    let client;
    let started = false;

    // Only trusted internal code may provide transactionClient.
    // The outer caller owns COMMIT, ROLLBACK and release.
    const external = options.transactionClient != null;

    try {
      client = external
        ? options.transactionClient
        : await pool.connect();

      if (!client || typeof client.query !== "function") {
        throw Error("INVALID_DATABASE_CLIENT");
      }

      if (!external) {
        await client.query("BEGIN");
        started = true;
      }

      const result = await client.query(
        `INSERT INTO paisarule_admin.admin_emails
           (admin_id, email, verified_at)
         SELECT a.admin_id, $2, NULL
         FROM paisarule_admin.admins a
         WHERE a.admin_id = $1
           AND a.role = 'MASTER_ADMIN'
           AND a.enabled = FALSE
           AND EXISTS (
             SELECT 1 FROM paisarule_admin.pin_credentials p
             WHERE p.admin_id = a.admin_id
           )
         ON CONFLICT DO NOTHING
         RETURNING admin_id, verified_at`,
        [identity.adminId, email]
      );

      if (!result || result.rowCount !== 1 ||
          !Array.isArray(result.rows) ||
          result.rows.length !== 1 ||
          result.rows[0].admin_id !== identity.adminId ||
          result.rows[0].verified_at !== null) {
        throw Error("EMAIL_ENROLLMENT_NOT_ELIGIBLE");
      }

      if (!external) {
        await client.query("COMMIT");
        started = false;
      }

      // External success remains provisional until outer COMMIT.
      return {
        success: true,
        emailRegistered: true,
        emailVerified: false,
        ...(external ? { pendingCommit: true } : {})
      };
    } catch {
      if (client && started) {
        try { await client.query("ROLLBACK"); } catch {}
      }
      return { success: false, error: "EMAIL_ENROLLMENT_FAILED" };
    } finally {
      if (!external &&
          client && typeof client.release === "function") {
        client.release();
      }
    }
  }

  return Object.freeze({ enroll });
}

module.exports = { createCloudAdminEmailEnrollment };