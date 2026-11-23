"use strict";

/*
 * PAISARULE D103
 *
 * Combines JWT verification and trusted JWKS retrieval.
 * Disabled by default.
 * No production routes or network listeners.
 */

const {
  createCloudAdminAccessJwtVerifier
} = require("./paisaruleCloudAdminAccessJwtVerifier");

const {
  createCloudAdminAccessJwksProvider
} = require("./paisaruleCloudAdminAccessJwksProvider");

function createCloudAdminAccessIntegration(options = {}) {
  if (options.enabled !== true) {
    return Object.freeze({
      enabled: false,
      verifyAccess: async () => false
    });
  }

  const {
    teamName,
    audience,
    allowedEmail,
    fetchImpl
  } = options;

  // Both factories validate their configuration.
  // Neither factory performs network I/O at creation.
  const getJwks = createCloudAdminAccessJwksProvider({
    enabled: true,
    teamName,
    fetchImpl
  });

  const verifyAccess = createCloudAdminAccessJwtVerifier({
    enabled: true,
    teamName,
    audience,
    allowedEmail,
    getJwks
  });

  return Object.freeze({
    enabled: true,
    verifyAccess
  });
}

module.exports = Object.freeze({
  createCloudAdminAccessIntegration
});