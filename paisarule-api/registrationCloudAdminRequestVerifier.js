"use strict";

const { mapVerifiedMasterAdmin } =
  require("./registrationCloudAdminPrincipal");

// Dependencies must be supplied by trusted server wiring.
// Never read identity, permissions or CSRF result from JSON.
function createRegistrationCloudAdminRequestVerifier(options = {}) {
  const { verifyAccess, readSessionToken,
    sessionService, verifyCsrf } = options;

  if (typeof verifyAccess !== "function" ||
      typeof readSessionToken !== "function" ||
      !sessionService ||
      typeof sessionService.verifySession !== "function" ||
      typeof verifyCsrf !== "function") {
    throw new Error("CLOUD_ADMIN_VERIFIER_DEPENDENCIES_REQUIRED");
  }

  async function authenticate(req, requireCsrf) {
    if (!req || typeof req !== "object") return null;

    try {
      if (await verifyAccess(req) !== true) return null;

      const token = await readSessionToken(req);
      if (typeof token !== "string" ||
          token.length < 16 || token.length > 4096) return null;

      const principal = await sessionService.verifySession(token);
      const mapped = mapVerifiedMasterAdmin(principal);
      if (!mapped) return null;

      if (requireCsrf) {
        const valid = await verifyCsrf({ req, principal });
        if (valid !== true) return null;
      }

      return mapped;
    } catch (_) {
      return null;
    }
  }

  return Object.freeze({
    authenticateRead: req => authenticate(req, false),
    authenticateWrite: req => authenticate(req, true)
  });
}

module.exports = Object.freeze({
  createRegistrationCloudAdminRequestVerifier
});
