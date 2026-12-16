"use strict";

// PAISARULE R50E-R5
// SERVER ONLY - NEVER INCLUDE IN EXE/APK/RENDERER.
// Local signing integration foundation.
// No upstream network execution or session issuance.

import {
  createOwnerAuthCloudflareSigner
} from "../../paisarule-registration-worker/ownerAuthCloudflareSigner.D521.mjs";

export function createNativeAuthSigningAdapter({
  enabled = false,
  secretHex,
  signerFactory = createOwnerAuthCloudflareSigner
} = {}) {

  if (enabled && !/^[a-fA-F0-9]{64}$/.test(secretHex || "")) {
    throw Error("SERVER_SIGNING_SECRET_REQUIRED");
  }

  if (typeof signerFactory !== "function") {
    throw Error("INVALID_SIGNER");
  }

  async function prepareLogin({
    credentials,
    trustedIngress
  } = {}) {

    if (!enabled) {
      throw Error("NATIVE_SIGNING_DISABLED");
    }

    // This dependency must ultimately be populated
    // exclusively by trusted server ingress code.
    // It must never come from a client JSON body.

    if (
      !trustedIngress ||
      trustedIngress.verified !== true ||
      typeof trustedIngress.clientIp !== "string" ||
      !trustedIngress.clientIp
    ) {
      throw Error("TRUSTED_INGRESS_REQUIRED");
    }

    if (
      !credentials ||
      typeof credentials !== "object" ||
      Array.isArray(credentials)
    ) {
      throw Error("INVALID_CREDENTIALS");
    }

    const keys = Object.keys(credentials).sort();

    if (
      keys.length !== 2 ||
      keys[0] !== "password" ||
      keys[1] !== "username" ||
      typeof credentials.username !== "string" ||
      !/^[a-z0-9._]{3,64}$/.test(credentials.username) ||
      typeof credentials.password !== "string" ||
      credentials.password.length < 12 ||
      credentials.password.length > 128 ||
      new TextEncoder().encode(credentials.password).length > 256 ||
      /[\u0000-\u001f\u007f]/.test(credentials.password)
    ) {
      throw Error("INVALID_CREDENTIALS");
    }

    const body = new TextEncoder().encode(
      JSON.stringify({
        username: credentials.username,
        password: credentials.password
      })
    );

    try {
      const signer = await signerFactory({
        secretHex
      });

      return await signer.sign({
        path: "/owner/auth/login",
        verifiedClientIp: trustedIngress.clientIp,
        body
      });

    } finally {
      body.fill(0);
    }
  }

  return Object.freeze({
    prepareLogin
  });
}