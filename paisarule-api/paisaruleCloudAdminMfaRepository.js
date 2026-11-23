"use strict";

// PAISARULE_C_ADMIN_R12
// Cloud Master Admin verified identity proof repository.
// Proof issuer/OTP verifier must be a separate trusted service.
// No device ID, DPAPI, Electron or local file dependency.

const {
  createHash
} = require("node:crypto");

const PROOF = /^[0-9a-f]{64}$/;

function digestProof(proof) {
  if (typeof proof !== "string" || !PROOF.test(proof)) {
    return null;
  }

  return createHash("sha256")
    .update(proof, "utf8")
    .digest("hex");
}

function createCloudAdminMfaRepository(pool) {
  if (!pool || typeof pool.query !== "function") {
    throw new Error("CLOUD_POSTGRES_POOL_REQUIRED");
  }

  async function validateIdentityProof(proof) {
    const digest = digestProof(proof);

    if (!digest) {
      return null;
    }

    try {
      const result = await pool.query(
        `SELECT p.admin_id
         FROM paisarule_admin.identity_proofs p
         JOIN paisarule_admin.admins a
           ON a.admin_id = p.admin_id
         WHERE p.proof_hash = $1
           AND p.verified_at IS NOT NULL
           AND p.verified_at <= NOW()
           AND p.expires_at > NOW()
           AND p.consumed_at IS NULL
           AND a.enabled = TRUE
           AND a.role = 'MASTER_ADMIN'
         LIMIT 1`,
        [digest]
      );

      if (
        !result ||
        result.rowCount !== 1 ||
        !Array.isArray(result.rows) ||
        result.rows.length !== 1 ||
        typeof result.rows[0].admin_id !== "string" ||
        !result.rows[0].admin_id
      ) {
        return null;
      }

      return {
        role: "MASTER_ADMIN",
        adminId: result.rows[0].admin_id
      };
    } catch {
      return null;
    }
  }

  async function consumeIdentityProof(input) {
    if (
      !input ||
      typeof input.adminId !== "string" ||
      !/^[A-Za-z0-9._:@-]{3,128}$/.test(input.adminId)
    ) {
      return false;
    }

    const digest = digestProof(input.proof);

    if (!digest) {
      return false;
    }

    try {
      // Atomic consume: competing requests cannot both succeed.
      const result = await pool.query(
        `UPDATE paisarule_admin.identity_proofs p
         SET consumed_at = NOW()
         FROM paisarule_admin.admins a
         WHERE p.proof_hash = $1
           AND p.admin_id = $2
           AND a.admin_id = p.admin_id
           AND a.enabled = TRUE
           AND a.role = 'MASTER_ADMIN'
           AND p.verified_at IS NOT NULL
           AND p.verified_at <= NOW()
           AND p.expires_at > NOW()
           AND p.consumed_at IS NULL
         RETURNING p.admin_id`,
        [digest, input.adminId]
      );

      return Boolean(
        result &&
        result.rowCount === 1 &&
        Array.isArray(result.rows) &&
        result.rows.length === 1 &&
        result.rows[0].admin_id === input.adminId
      );
    } catch {
      return false;
    }
  }

  return {
    validateIdentityProof,
    consumeIdentityProof
  };
}

module.exports = {
  createCloudAdminMfaRepository
};