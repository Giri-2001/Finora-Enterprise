"use strict";

// PAISARULE CLOUD SECURITY FOUNDATION
//
// No business-data access for Control Center.
// Branch scope comes from a server-verified session.
// Never authorize using a client-provided branchId alone.
//
// IMPORTANT: This is a policy module, not yet an
// integrated authentication or database security layer.

function deny(code) {
  const error = new Error(code);
  error.code = code;
  error.statusCode = 403;
  throw error;
}

function isVerifiedSession(session, role) {
  return Boolean(
    session &&
    typeof session === "object" &&
    session.serverVerified === true &&
    session.active === true &&
    session.role === role
  );
}

function requireAdminMetadataAccess(session) {
  if (!isVerifiedSession(session, "PAISARULE_ADMIN")) {
    deny("ADMIN_METADATA_ACCESS_DENIED");
  }

  return true;
}

function requireOwnerBranchAccess(session, branchId) {
  if (!isVerifiedSession(session, "OWNER")) {
    deny("OWNER_SESSION_REQUIRED");
  }

  if (
    typeof session.branchId !== "string" ||
    session.branchId.length === 0 ||
    typeof branchId !== "string" ||
    branchId.length === 0 ||
    session.branchId !== branchId
  ) {
    deny("CROSS_BRANCH_ACCESS_DENIED");
  }

  return Object.freeze({
    branchId: session.branchId
  });
}

function requireAdminBusinessDataAccess() {
  // PAISARULE admin must never receive
  // customer, loan, collection or report records.
  deny("ADMIN_BUSINESS_DATA_FORBIDDEN");
}

function requireText(value, name) {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > 256
  ) {
    deny("INVALID_ADMIN_METADATA_" + name);
  }

  return value;
}

function toAdminBranchSummary(session, record) {
  requireAdminMetadataAccess(session);

  if (
    !record ||
    typeof record !== "object" ||
    Array.isArray(record)
  ) {
    deny("INVALID_ADMIN_METADATA_RECORD");
  }

  // Explicit allowlist. Never spread a DB record.
  // No password, email, mobile, customer,
  // loan, collection, report or business payload.

  const summary = {
    ownerId: requireText(record.ownerId, "OWNER_ID"),
    branchId: requireText(record.branchId, "BRANCH_ID"),
    username: requireText(record.username, "USERNAME"),
    accountStatus: requireText(
      record.accountStatus,
      "ACCOUNT_STATUS"
    ),
    subscriptionStatus: requireText(
      record.subscriptionStatus,
      "SUBSCRIPTION_STATUS"
    )
  };

  if (
    record.subscriptionExpiresAt !== undefined &&
    record.subscriptionExpiresAt !== null
  ) {
    summary.subscriptionExpiresAt = requireText(
      record.subscriptionExpiresAt,
      "SUBSCRIPTION_EXPIRY"
    );
  }

  return Object.freeze(summary);
}

module.exports = {
  requireAdminMetadataAccess,
  requireOwnerBranchAccess,
  requireAdminBusinessDataAccess,
  toAdminBranchSummary
};