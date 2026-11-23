"use strict";

// PAISARULE C5-T2-R4
// Internal read-only repository.
// Not an HTTP endpoint and not an authorization boundary.

const QUERY = `
  SELECT
    a.registration_intent_id,
    a.business_id,
    a.branch_id,
    a.owner_email,
    a.approval_status,
    a.submitted_at,
    a.review_due_at,
    p.business_name,
    p.branch_area,
    p.owner_name,
    p.whatsapp,
    p.username,
    CURRENT_TIMESTAMP AS database_now
  FROM paisarule_registration_applications AS a
  INNER JOIN paisarule_registration_application_profiles AS p
    ON p.registration_intent_id = a.registration_intent_id
  WHERE a.approval_status = 'PENDING'
  ORDER BY a.review_due_at ASC, a.submitted_at ASC
  LIMIT $1
`;

function validDate(value) {
  const date = value instanceof Date ? value : new Date(value);

  if (!Number.isFinite(date.getTime())) {
    throw new Error("INVALID_APPROVAL_TIMESTAMP");
  }

  return date;
}

async function listPendingRegistrationApplications({
  client,
  authorized,
  limit = 100
}) {
  // The future HTTP handler must independently authenticate
  // an authorized Control Center administrator.
  if (authorized !== true) {
    throw new Error("ADMIN_AUTHORIZATION_REQUIRED");
  }

  if (!client || typeof client.query !== "function") {
    throw new Error("INVALID_DATABASE_CLIENT");
  }

  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error("INVALID_PAGE_LIMIT");
  }

  const result = await client.query(QUERY, [limit]);

  if (!result || !Array.isArray(result.rows)) {
    throw new Error("INVALID_DATABASE_RESULT");
  }

  return result.rows.map((row) => {
    const due = validDate(row.review_due_at);
    const now = validDate(row.database_now);
    const submitted = validDate(row.submitted_at);

    return {
      registrationIntentId: row.registration_intent_id,
      businessId: row.business_id,
      branchId: row.branch_id,
      businessName: row.business_name,
      branchName: row.branch_area,
      ownerName: row.owner_name,
      ownerEmail: row.owner_email,
      ownerMobile: row.whatsapp,
      username: row.username,
      approvalStatus: "PENDING",
      submittedAt: submitted.toISOString(),
      reviewDueAt: due.toISOString(),
      remainingSeconds: Math.max(
        0,
        Math.ceil((due.getTime() - now.getTime()) / 1000)
      ),
      autoApprovalDue: due.getTime() <= now.getTime(),
      loginReadiness: "AWAITING_APPROVAL"
    };
  });
}

module.exports = {
  listPendingRegistrationApplications
};