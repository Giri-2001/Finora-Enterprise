"use strict";

// PAISARULE C-ADMIN-R51-A
// Internal trusted backend use ONLY.
// Never expose the operation callback to HTTP clients.
// Operation must use the supplied transaction client.
// Secret is never logged or persisted in plaintext.

const crypto = require("node:crypto");

const UUID =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const HEX64 = /^[0-9a-f]{64}$/i;

const SCOPES = new Set([
  "ADMIN_ENROLL",
  "EMAIL_ENROLL",
  "EMAIL_OTP_ISSUE",
  "ADMIN_ACTIVATE"
]);

function createCloudAdminAtomicGrant(options = {}) {
  const {
    pool,
    scope,
    operation,
    enabled = false
  } = options;

  if (!pool || typeof pool.connect !== "function") {
    throw Error("POOL_REQUIRED");
  }

  if (!SCOPES.has(scope)) {
    throw Error("VALID_SCOPE_REQUIRED");
  }

  if (typeof operation !== "function") {
    throw Error("TRUSTED_OPERATION_REQUIRED");
  }

  async function execute(input = {}) {
    if (enabled !== true) {
      return {success:false,error:"BOOTSTRAP_DISABLED"};
    }

    if (!input || typeof input.grantId !== "string" ||
        !UUID.test(input.grantId) ||
        typeof input.secret !== "string" ||
        !HEX64.test(input.secret)) {
      return {success:false,error:"INVALID_GRANT_INPUT"};
    }

    const grantId = input.grantId.toLowerCase();
    let client;
    let started = false;

    try {
      client = await pool.connect();

      if (!client ||
          typeof client.query !== "function" ||
          typeof client.release !== "function") {
        throw Error("INVALID_DATABASE_CLIENT");
      }

      await client.query("BEGIN");
      started = true;

      const found = await client.query(
        "SELECT admin_id, secret_hash, failed_attempts " +
        "FROM paisarule_admin.bootstrap_grants " +
        "WHERE grant_id = $1 AND scope = $2 " +
        "AND consumed_at IS NULL AND revoked_at IS NULL " +
        "AND expires_at > NOW() " +
        "AND failed_attempts < 3 " +
        "FOR UPDATE",
        [grantId, scope]
      );

      if (!found || found.rowCount !== 1 ||
          !Array.isArray(found.rows) ||
          found.rows.length !== 1) {
        throw Error("GRANT_NOT_ELIGIBLE");
      }

      const row = found.rows[0];
      const stored = String(row.secret_hash || "").trim();

      if (typeof row.admin_id !== "string" ||
          row.admin_id.length < 3 ||
          row.admin_id.length > 128 ||
          !HEX64.test(stored)) {
        throw Error("INVALID_GRANT_RECORD");
      }

      const suppliedHash = crypto.createHash("sha256")
        .update(Buffer.from(input.secret, "hex"))
        .digest();

      const matches = crypto.timingSafeEqual(
        Buffer.from(stored, "hex"),
        suppliedHash
      );

      if (!matches) {
        const failed = await client.query(
          "UPDATE paisarule_admin.bootstrap_grants " +
          "SET failed_attempts = failed_attempts + 1 " +
          "WHERE grant_id = $1 AND scope = $2 " +
          "AND consumed_at IS NULL AND revoked_at IS NULL " +
          "AND expires_at > NOW() AND failed_attempts < 3",
          [grantId, scope]
        );

        if (!failed || failed.rowCount !== 1) {
          throw Error("FAILED_ATTEMPT_UPDATE_FAILED");
        }

        await client.query("COMMIT");
        started = false;

        return {success:false,error:"GRANT_DENIED"};
      }

      // This callback must use client, not pool.
      // Only trusted server-side code may supply it.
      const result = await operation(
        client,
        Object.freeze({
          adminId: row.admin_id,
          scope
        })
      );

      if (!result || result.success !== true) {
        throw Error("TRUSTED_OPERATION_FAILED");
      }

      const consumed = await client.query(
        "UPDATE paisarule_admin.bootstrap_grants " +
        "SET consumed_at = NOW() " +
        "WHERE grant_id = $1 AND scope = $2 " +
        "AND consumed_at IS NULL AND revoked_at IS NULL " +
        "AND expires_at > NOW() AND failed_attempts < 3 " +
        "RETURNING grant_id",
        [grantId, scope]
      );

      if (!consumed || consumed.rowCount !== 1 ||
          !Array.isArray(consumed.rows) ||
          consumed.rows.length !== 1 ||
          String(consumed.rows[0].grant_id).toLowerCase() !== grantId) {
        throw Error("GRANT_CONSUMPTION_FAILED");
      }

      await client.query("COMMIT");
      started = false;

      return {success:true};
    } catch {
      if (client && started) {
        try {
          await client.query("ROLLBACK");
        } catch {}
      }

      return {success:false,error:"BOOTSTRAP_OPERATION_FAILED"};
    } finally {
      if (client && typeof client.release === "function") {
        try {
          client.release();
        } catch {}
      }
    }
  }

  return Object.freeze({execute});
}

module.exports = {createCloudAdminAtomicGrant};