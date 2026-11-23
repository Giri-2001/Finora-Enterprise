"use strict";

const { readSessionCookie } =
  require("./paisaruleCloudAdminCloudSessionHttp");
const { createRegistrationCloudAdminRequestVerifier } =
  require("./registrationCloudAdminRequestVerifier");

// D244: dependency composition only.
// Do not derive authorization from request body or headers.
// All dependencies must be trusted server implementations.
function createRegistrationCloudAdminAuthIntegration(options = {}) {
  const { verifyAccess, sessionService, csrfService } = options;

  if (typeof verifyAccess !== "function" ||
      !sessionService ||
      typeof sessionService.verifySession !== "function" ||
      !csrfService ||
      typeof csrfService.verifyCsrf !== "function") {
    throw new Error("REGISTRATION_CLOUD_AUTH_DEPENDENCIES_REQUIRED");
  }

  const verifier = createRegistrationCloudAdminRequestVerifier({
    verifyAccess,
    readSessionToken: readSessionCookie,
    sessionService,
    verifyCsrf: input => csrfService.verifyCsrf(input)
  });

  return Object.freeze({
    authenticateRead: verifier.authenticateRead,
    authenticateWrite: verifier.authenticateWrite
  });
}

module.exports = Object.freeze({
  createRegistrationCloudAdminAuthIntegration
});
