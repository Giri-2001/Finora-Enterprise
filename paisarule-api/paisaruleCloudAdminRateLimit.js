"use strict";

/*
 * PAISARULE D125
 * PostgreSQL-backed atomic Master Admin rate limiter.
 *
 * Table migration must be explicitly approved and applied
 * separately before activating this service.
 *
 * No DDL, secrets or database connection at import time.
 */

const SEND = "/admin/cloud/v1/login/otp/send";
const VERIFY = "/admin/cloud/v1/login/otp/verify";

const WINDOW_SECONDS = 900;

const POLICY = Object.freeze({
  [SEND]: Object.freeze({
    action: "OTP_SEND",
    limit: 3
  }),
  [VERIFY]: Object.freeze({
    action: "OTP_VERIFY",
    limit: 10
  })
});

/*
 * A single INSERT ... ON CONFLICT statement provides
 * atomic counting across concurrent requests and
 * multiple Railway instances using the same PostgreSQL.
 *
 * PostgreSQL clock is authoritative.
 *
 * No client-supplied action, table name or SQL fragment
 * is interpolated into this statement.
 */
const ATOMIC_SQL = `
INSERT INTO paisarule_admin_auth_rate_limit
  (action, window_id, attempts)
VALUES
  (
    $1,
    floor(
      extract(epoch FROM statement_timestamp()) /
      $2::numeric
    )::bigint,
    1
  )
ON CONFLICT (action, window_id)
DO UPDATE SET
  attempts =
    paisarule_admin_auth_rate_limit.attempts + 1
WHERE
  paisarule_admin_auth_rate_limit.attempts < $3::integer
RETURNING attempts
`;

function createCloudAdminRateLimit(options = {}) {
  if (options.enabled !== true) {
    return async function disabled() {
      return false;
    };
  }

  const pool = options.pool;

  if (
    !pool ||
    typeof pool.query !== "function"
  ) {
    throw Error("RATE_LIMIT_POSTGRES_REQUIRED");
  }

  return async function rateLimit(req) {
    if (!req || req.method !== "POST") {
      return false;
    }

    const pathname =
      typeof req.url === "string"
        ? req.url
        : "";

    const policy = POLICY[pathname];

    if (!policy) return false;

    try {
      const result = await pool.query(
        ATOMIC_SQL,
        [
          policy.action,
          WINDOW_SECONDS,
          policy.limit
        ]
      );

      return Boolean(
        result &&
        result.rowCount === 1 &&
        Array.isArray(result.rows) &&
        result.rows.length === 1 &&
        Number.isInteger(
          Number(result.rows[0].attempts)
        ) &&
        Number(result.rows[0].attempts) >= 1 &&
        Number(result.rows[0].attempts) <= policy.limit
      );
    } catch {
      // Missing table, unavailable DB, permission failure:
      // fail closed. Never fall back to in-memory allowance.
      return false;
    }
  };
}

module.exports = Object.freeze({
  SEND,
  VERIFY,
  WINDOW_SECONDS,
  ATOMIC_SQL,
  createCloudAdminRateLimit
});