"use strict";

// PAISARULE_C_ADMIN_R10
// Server-side composition of authenticated Admin READ operations.
// No HTTP listener is registered by this module.
// Real approval/rejection writes remain intentionally disabled.

const {
  dispatchCloudAdmin
} = require("./paisaruleCloudAdminCore");

const {
  createCloudAdminRepository
} = require("./paisaruleCloudAdminRepository");

const {
  createCloudRegistrationReads
} = require("./paisaruleCloudAdminRegistrationReads");

function createCloudAdminService(pool, options = {}) {
  if (
    !pool ||
    typeof pool.query !== "function" ||
    typeof pool.connect !== "function"
  ) {
    throw new Error("CLOUD_DATABASE_POOL_REQUIRED");
  }

  const sessions = options.sessions ||
    createCloudAdminRepository(pool);

  const reads = options.reads ||
    createCloudRegistrationReads(pool);

  if (
    !sessions ||
    typeof sessions.verifySession !== "function" ||
    !reads ||
    typeof reads.listPending !== "function" ||
    typeof reads.listHistory !== "function"
  ) {
    throw new Error("INVALID_CLOUD_ADMIN_DEPENDENCIES");
  }

  async function dispatch(request) {
    const deps = {
      // This MUST read the authoritative cloud session.
      // A renderer-provided "verified" flag is never trusted.
      verifySession: token =>
        sessions.verifySession(token),

      listPending: input =>
        reads.listPending(input),

      listHistory: input =>
        reads.listHistory(input),

      // R10 is strictly READ ONLY.
      // Review writes require a separate, cloud-safe adapter.
      reviewApplication: async () => {
        throw new Error("CLOUD_REVIEW_NOT_ENABLED");
      }
    };

    return dispatchCloudAdmin(request, deps);
  }

  return { dispatch };
}

module.exports = {
  createCloudAdminService
};