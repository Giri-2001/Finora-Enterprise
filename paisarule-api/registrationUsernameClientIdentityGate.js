"use strict";

const {
  createUsernamePeerIdentity
} = require("./registrationUsernamePeerIdentity");

const DIRECT = "DIRECT_VERIFIED";
const PROXY_UNVERIFIED = "PROXIED_UNVERIFIED";

function createUsernameClientIdentityGate(options) {
  if (
    !options ||
    (options.mode !== DIRECT &&
     options.mode !== PROXY_UNVERIFIED)
  ) {
    throw new TypeError("EXPLICIT_NETWORK_MODE_REQUIRED");
  }

  // Both modes require a real HMAC secret.
  // An unverified proxy never becomes direct mode
  // merely because the request contains an IP.
  const identity = createUsernamePeerIdentity({
    secret: options.secret
  });

  const mode = options.mode;

  function resolve(request) {
    if (mode === PROXY_UNVERIFIED) {
      // We cannot establish the real client identity
      // through an unverified reverse proxy.
      // No fallback to proxy socket or HTTP headers.
      return null;
    }

    // DIRECT_VERIFIED is permitted only when deployment
    // configuration independently establishes that the
    // TCP peer is the real client.
    //
    // The caller must NOT select DIRECT_VERIFIED for a
    // Railway public reverse-proxy deployment without
    // independent topology verification.
    return identity.fromDirectSocket(request);
  }

  return Object.freeze({
    mode,
    resolve
  });
}

module.exports = {
  createUsernameClientIdentityGate,
  DIRECT_VERIFIED: DIRECT,
  PROXIED_UNVERIFIED: PROXY_UNVERIFIED
};