"use strict";

// PAISARULE C5-T2-R13-I1
// Read-only registration review history.
// Admin authorization is mandatory.
// Never accepts arbitrary SQL or column names.

const ALLOWED_STATUSES = new Set([
  "ALL",
  "PENDING",
  "APPROVED",
  "REJECTED"
]);

const HISTORY_SQL = `
  SELECT
    a.registration_intent_id,
    a.approval_status,
    a.submitted_at,
    a.review_due_at,
    a.reviewed_at,
    a.reviewed_by,
    a.decline_reason,
    p.business_name,
    p.branch_area,
    p.owner_name,
    p.whatsapp,
    a.owner_email
  FROM paisarule_registration_applications AS a
  INNER JOIN paisarule_registration_application_profiles AS p
    ON p.registration_intent_id = a.registration_intent_id
  WHERE ($1::text = 'ALL' OR a.approval_status = $1::text)
  ORDER BY a.submitted_at DESC, a.registration_intent_id DESC
  LIMIT $2
`;

function requiredTimestamp(value) {
  const date = value instanceof Date
    ? value
    : new Date(value);

  if (!Number.isFinite(date.getTime())) {
    throw new Error("INVALID_HISTORY_TIMESTAMP");
  }

  return date.toISOString();
}

function optionalTimestamp(value) {
  if (value === null || value === undefined) {
    return null;
  }

  return requiredTimestamp(value);
}

async function listRegistrationReviewHistory({
  pool,
  authorized,
  status = "ALL",
  limit = 100
}) {
  if (authorized !== true) {
    throw new Error("ADMIN_AUTHORIZATION_REQUIRED");
  }

  if (!pool || typeof pool.connect !== "function") {
    throw new Error("DATABASE_POOL_REQUIRED");
  }

  if (
    typeof status !== "string" ||
    !ALLOWED_STATUSES.has(status)
  ) {
    throw new Error("INVALID_HISTORY_STATUS");
  }

  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw new Error("INVALID_HISTORY_LIMIT");
  }

  const client = await pool.connect();

  try {
    // This function performs a SELECT only.
    // It never modifies review status.
    const result = await client.query(
      HISTORY_SQL,
      [status, limit]
    );

    if (
      !result ||
      !Array.isArray(result.rows) ||
      result.rows.length > limit
    ) {
      throw new Error("INVALID_HISTORY_RESULT");
    }

    const applications = result.rows.map((row) => {
      if (
        !row ||
        typeof row.registration_intent_id !== "string" ||
        !ALLOWED_STATUSES.has(row.approval_status) ||
        row.approval_status === "ALL" ||
        typeof row.business_name !== "string" ||
        typeof row.branch_area !== "string"
      ) {
        throw new Error("INVALID_HISTORY_RECORD");
      }

      return {
        registrationIntentId: row.registration_intent_id,
        businessName: row.business_name,
        branchName: row.branch_area,
        ownerName: row.owner_name,
        ownerMobile: row.whatsapp,
        ownerEmail: row.owner_email,
        approvalStatus: row.approval_status,
        submittedAt: requiredTimestamp(row.submitted_at),
        reviewDueAt: requiredTimestamp(row.review_due_at),
        reviewedAt: optionalTimestamp(row.reviewed_at),
        reviewedBy:
          typeof row.reviewed_by === "string"
            ? row.reviewed_by
            : null,
        declineReason:
          typeof row.decline_reason === "string"
            ? row.decline_reason
            : null
      };
    });

    return {
      applications,
      status,
      count: applications.length
    };
  } finally {
    client.release();
  }
}

module.exports = {
  listRegistrationReviewHistory
};