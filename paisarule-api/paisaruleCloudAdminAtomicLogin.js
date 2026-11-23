"use strict";

// PAISARULE_C_ADMIN_R14
// PostgreSQL atomic MFA-proof consumption + session insertion.
// No HTTP endpoint, schema migration or PIN enrollment.
// Transaction requires the SAME PostgreSQL connection.

const {
  createHash,
  randomBytes,
  randomUUID
} = require("node:crypto");

const PIN = /^[0-9]{10}$/;
const PROOF = /^[0-9a-f]{64}$/;
const ADMIN_ID = /^[A-Za-z0-9._:@-]{3,128}$/;

function failure(code) {
  return { success: false, error: code };
}

function digest(value) {
  return createHash("sha256")
    .update(value, "utf8")
    .digest("hex");
}

function createAtomicCloudAdminLogin(pool, adapters) {
  if (
    !pool ||
    typeof pool.connect !== "function" ||
    !adapters ||
    typeof adapters.validateIdentityProof !== "function" ||
    typeof adapters.verifyPinRateLimited !== "function"
  ) {
    throw new Error("ATOMIC_LOGIN_DEPENDENCIES_REQUIRED");
  }

  async function login(input) {
    if (
      !input ||
      typeof input.pin !== "string" ||
      !PIN.test(input.pin) ||
      typeof input.identityProof !== "string" ||
      !PROOF.test(input.identityProof)
    ) {
      return failure("INVALID_ADMIN_AUTH_REQUEST");
    }

    let identity;

    try {
      identity = await adapters.validateIdentityProof(
        input.identityProof
      );
    } catch {
      return failure("ADMIN_IDENTITY_NOT_VERIFIED");
    }

    if (
      !identity ||
      identity.role !== "MASTER_ADMIN" ||
      typeof identity.adminId !== "string" ||
      !ADMIN_ID.test(identity.adminId)
    ) {
      return failure("ADMIN_IDENTITY_NOT_VERIFIED");
    }

    let pinValid = false;

    try {
      pinValid = await adapters.verifyPinRateLimited({
        adminId: identity.adminId,
        pin: input.pin
      });
    } catch {
      return failure("ADMIN_AUTH_UNAVAILABLE");
    }

    if (pinValid !== true) {
      return failure("ADMIN_AUTH_DENIED");
    }

    const token = randomBytes(32).toString("hex");
    const sessionId = randomUUID();
    const tokenHash = digest(token);
    const proofHash = digest(input.identityProof);

    let client;
    let transactionStarted = false;

    try {
      client = await pool.connect();

      if (
        !client ||
        typeof client.query !== "function" ||
        typeof client.release !== "function"
      ) {
        return failure("ADMIN_DATABASE_UNAVAILABLE");
      }

      await client.query("BEGIN");
      transactionStarted = true;

      // PostgreSQL UPDATE is atomic. A consumed or expired
      // proof cannot be claimed twice, even across devices.
      const claimed = await client.query(
        `UPDATE paisarule_admin.identity_proofs p
         SET consumed_at = NOW()
         FROM paisarule_admin.admins a
         WHERE p.proof_hash = $1
           AND p.admin_id = $2
           AND a.admin_id = p.admin_id
           AND a.enabled = TRUE
           AND a.role = 'MASTER_ADMIN'
           AND p.verified_at <= NOW()
           AND p.expires_at > NOW()
           AND p.consumed_at IS NULL
         RETURNING p.admin_id`,
        [proofHash, identity.adminId]
      );

      if (
        claimed.rowCount !== 1 ||
        !Array.isArray(claimed.rows) ||
        claimed.rows.length !== 1 ||
        claimed.rows[0].admin_id !== identity.adminId
      ) {
        throw new Error("MFA_PROOF_NOT_CLAIMED");
      }

      const saved = await client.query(
        `INSERT INTO paisarule_admin.sessions
           (session_id, admin_id, token_hash,
            step_up_verified, expires_at)
         SELECT
           $1, a.admin_id, $3, TRUE,
           NOW() + INTERVAL '30 minutes'
         FROM paisarule_admin.admins a
         WHERE a.admin_id = $2
           AND a.enabled = TRUE
           AND a.role = 'MASTER_ADMIN'
         ON CONFLICT DO NOTHING
         RETURNING session_id, expires_at`,
        [sessionId, identity.adminId, tokenHash]
      );

      if (
        saved.rowCount !== 1 ||
        !Array.isArray(saved.rows) ||
        saved.rows.length !== 1 ||
        String(saved.rows[0].session_id) !== sessionId
      ) {
        throw new Error("ADMIN_SESSION_INSERT_FAILED");
      }

      const expiry = new Date(
        saved.rows[0].expires_at
      );

      if (!Number.isFinite(expiry.getTime())) {
        throw new Error("INVALID_SESSION_EXPIRY");
      }

      await client.query("COMMIT");
      transactionStarted = false;

      return {
        success: true,
        token,
        sessionId,
        expiresAt: expiry.toISOString()
      };
    } catch {
      if (client && transactionStarted) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // Fail closed.
        }
      }

      return failure("ATOMIC_ADMIN_LOGIN_FAILED");
    } finally {
      if (client && typeof client.release === "function") {
        client.release();
      }
    }
  }

  return { login };
}

module.exports = {
  createAtomicCloudAdminLogin
};