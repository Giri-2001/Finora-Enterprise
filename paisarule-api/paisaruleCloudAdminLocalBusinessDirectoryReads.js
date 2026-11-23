"use strict";

// PAISARULE D80-R2
// Local test-only Business Directory repository.
// No HTTP listener, no automatic connection, no production activation.

const DATABASES = new Set([
  "finora_p557g_e0e464ee5c",
  "finora_p559i_live_test",
  "finora_p597v_service",
  "finora_p598p_fresh",
  "finora_p598y_restore"
]);

// Correct UUID: 8-4-4-4-12, exactly five groups.
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const SQL = `
  SELECT
    b.business_id AS "businessId",
    b.business_name AS "businessName",
    b.status AS "businessStatus",
    o.owner_id AS "ownerId",
    o.full_name AS "ownerName",
    o.status AS "ownerStatus",
    br.branch_id AS "branchId",
    br.branch_name AS "branchName",
    br.status AS "branchStatus"
  FROM public.businesses b
  JOIN public.owners o
    ON o.owner_id = b.owner_id
  LEFT JOIN public.branches br
    ON br.business_id = b.business_id
  ORDER BY b.business_id, br.branch_id
  LIMIT $1
`;

function createLocalBusinessDirectoryReads(options = {}) {
  if (
    process.env.RAILWAY_PROJECT_ID ||
    process.env.RAILWAY_ENVIRONMENT_ID
  ) {
    throw Error("PRODUCTION_ENVIRONMENT_DENIED");
  }

  const { pool, database } = options;

  if (
    !DATABASES.has(database) ||
    !pool ||
    typeof pool.connect !== "function"
  ) {
    throw Error("LOCAL_DIRECTORY_CONFIGURATION_INVALID");
  }

  async function list(input = {}) {
    const admin = input.admin;
    const limit = input.limit === undefined ? 100 : input.limit;

    if (
      !admin ||
      admin.role !== "MASTER_ADMIN" ||
      admin.adminId !== "paisarule-master-admin" ||
      admin.active !== true ||
      admin.stepUpVerified !== true ||
      typeof admin.sessionId !== "string" ||
      !UUID.test(admin.sessionId)
    ) {
      throw Error("MASTER_ADMIN_REQUIRED");
    }

    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100
    ) {
      throw Error("INVALID_DIRECTORY_LIMIT");
    }

    const client = await pool.connect();

    if (
      !client ||
      typeof client.query !== "function" ||
      typeof client.release !== "function"
    ) {
      if (client && typeof client.release === "function") {
        client.release();
      }
      throw Error("INVALID_LOCAL_DATABASE_CLIENT");
    }

    let transaction = false;

    try {
      await client.query("BEGIN READ ONLY");
      transaction = true;

      await client.query(
        "SET LOCAL statement_timeout = '5000ms'"
      );

      const identity = await client.query(
        `SELECT current_database() AS db,
                host(inet_server_addr())::text AS host,
                inet_server_port() AS port`
      );

      const row = identity?.rows?.[0];

      if (
        identity?.rowCount !== 1 ||
        row?.db !== database ||
        row?.host !== "127.0.0.1" ||
        Number(row?.port) !== 5432
      ) {
        throw Error("LOCAL_DATABASE_IDENTITY_DENIED");
      }

      const result = await client.query(SQL, [limit]);

      if (
        !result ||
        !Array.isArray(result.rows) ||
        result.rows.length > limit
      ) {
        throw Error("INVALID_DIRECTORY_RESULT");
      }

      const required = [
        "businessId",
        "businessName",
        "businessStatus",
        "ownerId",
        "ownerName",
        "ownerStatus"
      ];

      const records = result.rows.map(row => {
        if (
          !row ||
          required.some(key =>
            typeof row[key] !== "string" ||
            row[key].length === 0
          )
        ) {
          throw Error("INVALID_DIRECTORY_RECORD");
        }

        for (const key of [
          "branchId",
          "branchName",
          "branchStatus"
        ]) {
          if (
            row[key] !== null &&
            typeof row[key] !== "string"
          ) {
            throw Error("INVALID_BRANCH_RECORD");
          }
        }

        return {
          businessId: row.businessId,
          businessName: row.businessName,
          businessStatus: row.businessStatus,
          ownerId: row.ownerId,
          ownerName: row.ownerName,
          ownerStatus: row.ownerStatus,
          branchId: row.branchId,
          branchName: row.branchName,
          branchStatus: row.branchStatus
        };
      });

      return {
        source: "LOCAL_TEST_ONLY",
        records,
        count: records.length
      };
    } finally {
      if (transaction) {
        try {
          await client.query("ROLLBACK");
        } catch {}
      }

      client.release();
    }
  }

  return Object.freeze({ list });
}

module.exports = Object.freeze({
  createLocalBusinessDirectoryReads
});