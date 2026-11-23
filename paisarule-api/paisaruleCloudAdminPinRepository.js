"use strict";

// PAISARULE_C_ADMIN_R6_F1
// Server-authoritative Cloud Admin PIN verification.
// No HTTP route, database connection or enrollment is activated here.

const {
  scryptSync, randomBytes, timingSafeEqual
} = require("node:crypto");

const PIN = /^[0-9]{10}$/;
const HEX32 = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;

function derive(pin, salt) {
  return scryptSync(pin, salt, 32, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024
  });
}

// Internal enrollment utility. Never expose directly to public HTTP.
function createPinCredential(pin) {
  if (typeof pin !== "string" || !PIN.test(pin)) {
    throw new Error("ADMIN_PIN_MUST_HAVE_10_DIGITS");
  }
  const salt = randomBytes(16);
  return {
    pinSalt: salt.toString("hex"),
    pinHash: derive(pin, salt).toString("hex")
  };
}

function createCloudAdminPinRepository(pool) {
  if (!pool || typeof pool.connect !== "function") {
    throw new Error("POSTGRES_TRANSACTION_POOL_REQUIRED");
  }

  async function verifyPinRateLimited(input) {
    if (
      !input ||
      typeof input.adminId !== "string" ||
      input.adminId.length < 1 ||
      input.adminId.length > 128 ||
      typeof input.pin !== "string" ||
      !PIN.test(input.pin)
    ) {
      return false;
    }

    let client;
    let transactionStarted = false;

    try {
      client = await pool.connect();

      if (
        !client ||
        typeof client.query !== "function" ||
        typeof client.release !== "function"
      ) {
        return false;
      }

      await client.query("BEGIN");
      transactionStarted = true;

      const result = await client.query(
        `SELECT p.pin_salt, p.pin_hash,
                p.failed_attempts, p.locked_until
         FROM paisarule_admin.pin_credentials p
         JOIN paisarule_admin.admins a
           ON a.admin_id = p.admin_id
         WHERE p.admin_id = $1
           AND a.enabled = TRUE
           AND a.role = 'MASTER_ADMIN'
         FOR UPDATE OF p`,
        [input.adminId]
      );

      if (
        result.rowCount !== 1 ||
        !Array.isArray(result.rows) ||
        result.rows.length !== 1
      ) {
        await client.query("COMMIT");
        transactionStarted = false;
        return false;
      }

      const row = result.rows[0];

      if (
        typeof row.pin_salt !== "string" ||
        !HEX32.test(row.pin_salt) ||
        typeof row.pin_hash !== "string" ||
        !HEX64.test(row.pin_hash) ||
        !Number.isInteger(row.failed_attempts) ||
        row.failed_attempts < 0
      ) {
        throw new Error("INVALID_PIN_RECORD");
      }

      const now = Date.now();
      const lock = row.locked_until === null
        ? 0
        : new Date(row.locked_until).getTime();

      if (!Number.isFinite(lock)) {
        throw new Error("INVALID_LOCK_TIMESTAMP");
      }

      if (lock > now) {
        await client.query("COMMIT");
        transactionStarted = false;
        return false;
      }

      const candidate = derive(
        input.pin,
        Buffer.from(row.pin_salt, "hex")
      );

      const expected = Buffer.from(row.pin_hash, "hex");
      const valid = timingSafeEqual(candidate, expected);

      const previous = lock !== 0 && lock <= now
        ? 0
        : row.failed_attempts;

      const failures = valid
        ? 0
        : Math.min(MAX_FAILURES, previous + 1);

      const nextLock = !valid && failures >= MAX_FAILURES
        ? new Date(now + LOCK_MS).toISOString()
        : null;

      const updated = await client.query(
        `UPDATE paisarule_admin.pin_credentials
         SET failed_attempts = $2,
             locked_until = $3,
             updated_at = NOW()
         WHERE admin_id = $1`,
        [input.adminId, failures, nextLock]
      );

      if (updated.rowCount !== 1) {
        throw new Error("PIN_COUNTER_UPDATE_FAILED");
      }

      await client.query("COMMIT");
      transactionStarted = false;
      return valid;

    } catch {
      // Rollback only when BEGIN completed successfully.
      if (client && transactionStarted) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // Database may be disconnected. Fail closed.
        }
      }
      return false;

    } finally {
      if (client && typeof client.release === "function") {
        client.release();
      }
    }
  }

  return { verifyPinRateLimited };
}

module.exports = {
  createPinCredential,
  createCloudAdminPinRepository
};