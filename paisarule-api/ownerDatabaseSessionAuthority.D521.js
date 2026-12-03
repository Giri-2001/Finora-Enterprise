// PAISARULE D521-R20
// Trusted lookup must return databaseNow and expiresAt
// as canonical UTC ISO timestamps from the database.
// Never populate these fields from client input.
// Production wiring and database lookup are separate.
"use strict";

const crypto = require("node:crypto");

const {
  requireOwnerBranchAccess,
  requireAdminMetadataAccess,
  requireAdminBusinessDataAccess,
  toAdminBranchSummary
} = require("./ownerPrivacyPolicy");

// Trusted backend lookup contract:
// lookupByTokenDigest(sha256Hex) must query the
// authoritative server-side session store.
//
// Browser-supplied userId, role, branchId and
// serverVerified values are NEVER trusted.
//
// This module does not issue credentials, persist
// sessions or implement an HTTP endpoint.

const TOKEN_FORMAT = /^Bearer ([a-f0-9]{64})$/i;
const HEX_64 = /^[a-f0-9]{64}$/;

function denied() {
  const error = new Error("SESSION_NOT_AUTHORIZED");
  error.code = "SESSION_NOT_AUTHORIZED";
  error.statusCode = 401;
  return error;
}

function forbidden() {
  const error = new Error("ACCESS_DENIED");
  error.code = "ACCESS_DENIED";
  error.statusCode = 403;
  return error;
}

function validId(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 256 &&
    value.trim() === value
  );
}

function createOwnerDatabaseSessionAuthority(options) {
  if (
    !options ||
    typeof options.lookupByTokenDigest !== "function"
  ) {
    throw new TypeError("TRUSTED_LOOKUP_REQUIRED");
  }

  const lookup = options.lookupByTokenDigest;
  // Database lookup supplies authoritative server time.

  async function resolve(header) {
    if (typeof header !== "string") {
      throw denied();
    }

    const match = TOKEN_FORMAT.exec(header);

    if (!match) {
      throw denied();
    }

    const digest = crypto
      .createHash("sha256")
      .update(match[1].toLowerCase(), "utf8")
      .digest("hex");

    if (!HEX_64.test(digest)) {
      throw denied();
    }

    let record;

    try {
      record = await lookup(digest);
    } catch (_) {
      // Never disclose database or session internals.
      throw denied();
    }

    if (
      !record ||
      typeof record !== "object" ||
      Array.isArray(record) ||
      record.active !== true ||
      record.revokedAt != null ||
      !validId(record.ownerId) ||
      !["OWNER", "PAISARULE_ADMIN"].includes(record.role)
    ) {
      throw denied();
    }

    const expiresAt = Date.parse(record.expiresAt);
    if (
      typeof record.databaseNow !== "string" ||
      typeof record.expiresAt !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(record.databaseNow) ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(record.expiresAt)
    ) {
      throw denied();
    }

    const currentTime = Date.parse(record.databaseNow);

    if (
      !Number.isFinite(currentTime) ||
      !Number.isFinite(expiresAt) ||
      new Date(currentTime).toISOString() !== record.databaseNow ||
      new Date(expiresAt).toISOString() !== record.expiresAt
    ) {
      throw denied();
    }

    if (
      !Number.isFinite(expiresAt) ||
      !Number.isFinite(currentTime) ||
      expiresAt <= currentTime
    ) {
      throw denied();
    }

    if (
      record.role === "OWNER" &&
      !validId(record.branchId)
    ) {
      throw denied();
    }

    // Only records resolved from the trusted
    // server-side lookup reach this projection.
    return Object.freeze({
      serverVerified: true,
      active: true,
      role: record.role,
      ownerId: record.ownerId,
      branchId:
        record.role === "OWNER"
          ? record.branchId
          : null
    });
  }

  async function authorizeOwner(header, branchId) {
    const session = await resolve(header);

    if (session.role !== "OWNER") {
      throw forbidden();
    }

    return requireOwnerBranchAccess(
      session,
      branchId
    );
  }

  async function authorizeAdmin(header) {
    const session = await resolve(header);

    requireAdminMetadataAccess(session);

    return Object.freeze({
      ownerId: session.ownerId,
      role: session.role
    });
  }

  async function adminBranchSummary(header, record) {
    const session = await resolve(header);
    return toAdminBranchSummary(session, record);
  }

  async function denyAdminBusinessData(header) {
    const session = await resolve(header);
    requireAdminMetadataAccess(session);
    return requireAdminBusinessDataAccess();
  }

  return Object.freeze({
    authorizeOwner,
    authorizeAdmin,
    adminBranchSummary,
    denyAdminBusinessData
  });
}

module.exports = {
  createOwnerDatabaseSessionAuthority
};