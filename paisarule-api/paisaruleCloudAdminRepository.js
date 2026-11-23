"use strict";

// PAISARULE_C_ADMIN_R5
// Shared PostgreSQL repository for server-side Admin sessions.
// Dependency injection only: no pool is created here.
// No local storage or Electron dependencies.

const { createHash } = require("node:crypto");

const HEX64 = /^[0-9a-f]{64}$/;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function tokenHash(token) {
  if (typeof token !== "string" ||
      !HEX64.test(token)) {
    return null;
  }

  return createHash("sha256")
    .update(token, "utf8")
    .digest("hex");
}

function createCloudAdminRepository(pool) {
  if (!pool || typeof pool.query !== "function") {
    throw new Error("ADMIN_POSTGRES_POOL_REQUIRED");
  }

  async function createSession(record) {
    if (
      !record ||
      !UUID.test(String(record.sessionId || "")) ||
      !HEX64.test(String(record.tokenHash || "")) ||
      typeof record.adminId !== "string" ||
      record.adminId.length < 1 ||
      record.adminId.length > 128 ||
      record.role !== "MASTER_ADMIN" ||
      record.stepUpVerified !== true
    ) {
      return false;
    }

    const expiry = new Date(record.expiresAt);
    const delta = expiry.getTime() - Date.now();

    if (
      !Number.isFinite(delta) ||
      delta <= 0 ||
      delta > 31 * 60 * 1000
    ) {
      return false;
    }

    try {
      const result = await pool.query(
        `INSERT INTO paisarule_admin.sessions
          (session_id, admin_id, token_hash,
           step_up_verified, expires_at)
         SELECT $1, a.admin_id, $3, $4, $5
         FROM paisarule_admin.admins a
         WHERE a.admin_id = $2
           AND a.role = 'MASTER_ADMIN'
           AND a.enabled = TRUE
         ON CONFLICT DO NOTHING`,
        [
          record.sessionId,
          record.adminId,
          record.tokenHash,
          true,
          expiry.toISOString()
        ]
      );

      return result.rowCount === 1;
    } catch {
      return false;
    }
  }

  async function verifySession(token) {
    const digest = tokenHash(token);

    if (!digest) {
      return null;
    }

    try {
      const result = await pool.query(
        `SELECT
           s.session_id,
           s.admin_id,
           s.step_up_verified
         FROM paisarule_admin.sessions s
         JOIN paisarule_admin.admins a
           ON a.admin_id = s.admin_id
         WHERE s.token_hash = $1
           AND s.revoked_at IS NULL
           AND s.expires_at > NOW()
           AND a.enabled = TRUE
           AND a.role = 'MASTER_ADMIN'
         LIMIT 1`,
        [digest]
      );

      if (
        result.rowCount !== 1 ||
        !Array.isArray(result.rows) ||
        result.rows.length !== 1
      ) {
        return null;
      }

      const row = result.rows[0];

      if (
        typeof row.admin_id !== "string" ||
        !row.admin_id ||
        typeof row.session_id !== "string" ||
        !UUID.test(row.session_id) ||
        typeof row.step_up_verified !== "boolean"
      ) {
        return null;
      }

      return {
        role: "MASTER_ADMIN",
        adminId: row.admin_id,
        sessionId: row.session_id,
        active: true,
        stepUpVerified: row.step_up_verified
      };
    } catch {
      return null;
    }
  }

  async function revokeSession(input) {
    if (!input || !HEX64.test(
      String(input.tokenHash || "")
    )) {
      return false;
    }

    try {
      const result = await pool.query(
        `UPDATE paisarule_admin.sessions
         SET revoked_at = NOW()
         WHERE token_hash = $1
           AND revoked_at IS NULL
           AND expires_at > NOW()
         RETURNING session_id`,
        [input.tokenHash]
      );

      return result.rowCount === 1;
    } catch {
      return false;
    }
  }

  return {
    createSession,
    verifySession,
    revokeSession
  };
}

module.exports = {
  createCloudAdminRepository
};