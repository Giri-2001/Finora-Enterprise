"use strict";

// PAISARULE_C_ADMIN_R19
//
// Internal Master Admin enrollment foundation.
// Not an HTTP route. Not automatically executed.
//
// A trusted server-side bootstrap authority must identify
// and authorize the administrator before enrollment.
//
// Newly enrolled identities are DISABLED by default.
// Activation is a separate privileged operation.
//
// Never log a PIN, hash, salt, or bootstrap credential.

const {
  createPinCredential
} = require("./paisaruleCloudAdminPinRepository");

const ADMIN_ID = /^[A-Za-z0-9._:@-]{3,128}$/;
const PIN = /^[0-9]{10}$/;

function failure(code) {
  return {
    success: false,
    error: code
  };
}

function createCloudAdminEnrollment(pool, options = {}) {
  if (!pool || typeof pool.connect !== "function") {
    throw new Error("ADMIN_TRANSACTION_POOL_REQUIRED");
  }

  if (typeof options.authorizeBootstrap !== "function") {
    throw new Error("TRUSTED_BOOTSTRAP_AUTHORITY_REQUIRED");
  }

  async function enroll(input) {
    if (
      !input ||
      typeof input.pin !== "string" ||
      !PIN.test(input.pin)
    ) {
      return failure("INVALID_ADMIN_PIN");
    }

    // Identity comes from the trusted bootstrap authority.
    // Never accept adminId or authorized:true from input.
    let identity;

    try {
      identity = await options.authorizeBootstrap();
    } catch {
      return failure("ADMIN_BOOTSTRAP_DENIED");
    }

    if (
      !identity ||
      identity.authorized !== true ||
      identity.role !== "MASTER_ADMIN" ||
      typeof identity.adminId !== "string" ||
      !ADMIN_ID.test(identity.adminId)
    ) {
      return failure("ADMIN_BOOTSTRAP_DENIED");
    }

    let credential;

    try {
      credential = createPinCredential(input.pin);
    } catch {
      return failure("ADMIN_CREDENTIAL_PREPARATION_FAILED");
    }

    let client;
    let started = false;

    try {
      // A trusted internal caller may supply an existing transaction.
      // The caller retains ownership of COMMIT, ROLLBACK and release.
      const external = options.transactionClient != null;

      client = external
        ? options.transactionClient
        : await pool.connect();

      if (
        !client ||
        typeof client.query !== "function" ||
        (!external && typeof client.release !== "function")
      ) {
        return failure("ADMIN_DATABASE_UNAVAILABLE");
      }

      if (!external) {
        await client.query("BEGIN");
        started = true;
      }

      // Enrollment never enables the Admin automatically.
      // Existing Admin identities are never overwritten.
      const admin = await client.query(
        `INSERT INTO paisarule_admin.admins
           (admin_id, role, enabled)
         VALUES ($1, 'MASTER_ADMIN', FALSE)
         ON CONFLICT DO NOTHING
         RETURNING admin_id`,
        [identity.adminId]
      );

      if (
        !admin ||
        admin.rowCount !== 1 ||
        !Array.isArray(admin.rows) ||
        admin.rows.length !== 1 ||
        admin.rows[0].admin_id !== identity.adminId
      ) {
        throw new Error("ADMIN_ALREADY_ENROLLED");
      }

      // No PIN replacement or default PIN.
      const stored = await client.query(
        `INSERT INTO paisarule_admin.pin_credentials
           (admin_id, pin_salt, pin_hash,
            failed_attempts, locked_until)
         VALUES ($1, $2, $3, 0, NULL)
         ON CONFLICT DO NOTHING
         RETURNING admin_id`,
        [
          identity.adminId,
          credential.pinSalt,
          credential.pinHash
        ]
      );

      if (
        !stored ||
        stored.rowCount !== 1 ||
        !Array.isArray(stored.rows) ||
        stored.rows.length !== 1 ||
        stored.rows[0].admin_id !== identity.adminId
      ) {
        throw new Error("ADMIN_PIN_ENROLLMENT_CONFLICT");
      }

      if (!external) {
        await client.query("COMMIT");
        started = false;
      }

      // External success is provisional until the owner commits.
      return {
        success: true,
        adminId: identity.adminId,
        enabled: false,
        activationRequired: true,
        ...(external ? { pendingCommit: true } : {})
      };

    } catch {
      if (client && started) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // Fail closed.
        }
      }

      return failure("ADMIN_ENROLLMENT_NOT_COMMITTED");

    } finally {
      if (options.transactionClient == null &&
          client && typeof client.release === "function") {
        client.release();
      }
    }
  }

  return { enroll };
}

module.exports = {
  createCloudAdminEnrollment
};