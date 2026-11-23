"use strict";

// PAISARULE_C_ADMIN_R9
// Shared Cloud Registration READ adapter.
// No HTTP endpoints, no separate database, no writes.
// Caller must first verify a live MASTER_ADMIN cloud session.

const {
  listPendingRegistrationApplications
} = require("./registrationAdminPendingRepository");

const {
  listRegistrationReviewHistory
} = require("./registrationAdminReviewHistoryRepository");

const STATUSES = new Set([
  "ALL", "PENDING", "APPROVED", "REJECTED"
]);

function createCloudRegistrationReads(pool, overrides = {}) {
  if (!pool || typeof pool.connect !== "function") {
    throw new Error("CLOUD_DATABASE_POOL_REQUIRED");
  }

  const pendingReader =
    overrides.pendingReader || listPendingRegistrationApplications;

  const historyReader =
    overrides.historyReader || listRegistrationReviewHistory;

  if (
    typeof pendingReader !== "function" ||
    typeof historyReader !== "function"
  ) {
    throw new Error("INVALID_REGISTRATION_READERS");
  }

  function assertRequest(input) {
    if (
      !input ||
      typeof input.adminId !== "string" ||
      !/^[A-Za-z0-9._:@-]{3,128}$/.test(input.adminId) ||
      !Number.isInteger(input.limit) ||
      input.limit < 1 ||
      input.limit > 100
    ) {
      throw new Error("INVALID_CLOUD_ADMIN_READ_REQUEST");
    }
  }

  async function listPending(input) {
    assertRequest(input);

    const client = await pool.connect();

    if (
      !client ||
      typeof client.query !== "function" ||
      typeof client.release !== "function"
    ) {
      throw new Error("INVALID_CLOUD_DATABASE_CLIENT");
    }

    try {
      const records = await pendingReader({
        client,
        authorized: true,
        limit: input.limit
      });

      if (
        !Array.isArray(records) ||
        records.length > input.limit
      ) {
        throw new Error("INVALID_CLOUD_PENDING_RESULT");
      }

      return records;
    } finally {
      client.release();
    }
  }

  async function listHistory(input) {
    assertRequest(input);

    if (!STATUSES.has(input.status)) {
      throw new Error("INVALID_CLOUD_HISTORY_FILTER");
    }

    const result = await historyReader({
      pool,
      authorized: true,
      status: input.status,
      limit: input.limit
    });

    // Accept the existing repository's result envelope,
    // or a directly returned array. Never silently return [].
    const rows = Array.isArray(result)
      ? result
      : result && result.applications;

    if (
      !Array.isArray(rows) ||
      rows.length > input.limit
    ) {
      throw new Error("INVALID_CLOUD_HISTORY_RESULT");
    }

    return rows;
  }

  return {
    listPending,
    listHistory
  };
}

module.exports = {
  createCloudRegistrationReads
};