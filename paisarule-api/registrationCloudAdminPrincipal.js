"use strict";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Input must come from a trusted server-side session verifier.
// Never construct this identity from client JSON or headers.
function mapVerifiedMasterAdmin(principal) {
  if (!principal || typeof principal !== "object" ||
      Array.isArray(principal)) return null;

  if (principal.role !== "MASTER_ADMIN" ||
      principal.adminId !== "paisarule-master-admin" ||
      principal.active !== true ||
      principal.stepUpVerified !== true ||
      typeof principal.sessionId !== "string" ||
      !UUID.test(principal.sessionId)) return null;

  return Object.freeze({
    authenticated: true,
    role: "PAISARULE_ADMIN",
    canReviewRegistrations: true,
    reviewerId: principal.adminId
  });
}

function createRegistrationCloudAdminAuthenticator({
  verifyAuthenticatedSession
} = {}) {
  if (typeof verifyAuthenticatedSession !== "function") {
    throw new TypeError("VERIFIED_SESSION_REQUIRED");
  }

  return async function authenticateAdmin(req) {
    if (!req || typeof req !== "object") return null;
    try {
      const principal = await verifyAuthenticatedSession(req);
      return mapVerifiedMasterAdmin(principal);
    } catch (_) {
      return null;
    }
  };
}

module.exports = Object.freeze({
  mapVerifiedMasterAdmin,
  createRegistrationCloudAdminAuthenticator
});
