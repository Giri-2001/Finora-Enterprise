"use strict";

// PAISARULE C-ADMIN-R48-B
// Internal-only bootstrap authority foundation.
// No HTTP handler, no database access, no secret storage.
// A trusted local CLI must supply the operator proof later.

const crypto = require("node:crypto");

const HEX64 = /^[0-9a-f]{64}$/i;
const ADMIN_ID = /^[A-Za-z0-9._:@-]{3,128}$/;

function createCloudAdminBootstrapAuthority(options = {}) {
  const {
    enabled = false,
    adminId,
    expectedSecretHash,
    readOperatorSecret
  } = options;

  if (typeof readOperatorSecret !== "function") {
    throw Error("TRUSTED_OPERATOR_INPUT_REQUIRED");
  }

  if (enabled !== true) {
    return Object.freeze({
      authorizeBootstrap: async () => null,
      verifyActivationAuthority: async () => null
    });
  }

  if (typeof adminId !== "string" ||
      !ADMIN_ID.test(adminId)) {
    throw Error("VALID_ADMIN_ID_REQUIRED");
  }

  if (typeof expectedSecretHash !== "string" ||
      !HEX64.test(expectedSecretHash)) {
    throw Error("VALID_BOOTSTRAP_HASH_REQUIRED");
  }

  const expected = Buffer.from(expectedSecretHash, "hex");

  let consumed = false;
  let busy = false;
  let failures = 0;

  async function authorize() {
    if (consumed || busy || failures >= 3) {
      return null;
    }

    busy = true;

    try {
      const supplied = await readOperatorSecret();

      // Require a 32-byte randomly generated token in hex.
      if (typeof supplied !== "string" ||
          !HEX64.test(supplied)) {
        failures++;
        return null;
      }

      const actual = crypto.createHash("sha256")
        .update(Buffer.from(supplied, "hex"))
        .digest();

      if (!crypto.timingSafeEqual(actual, expected)) {
        failures++;
        return null;
      }

      // Consume before returning authority.
      consumed = true;

      return Object.freeze({
        authorized: true,
        role: "MASTER_ADMIN",
        adminId
      });
    } catch {
      failures++;
      return null;
    } finally {
      busy = false;
    }
  }

  return Object.freeze({
    authorizeBootstrap: authorize,
    verifyActivationAuthority: authorize
  });
}

module.exports = {
  createCloudAdminBootstrapAuthority
};