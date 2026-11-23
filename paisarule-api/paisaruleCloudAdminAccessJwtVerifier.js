"use strict";

/*
 * PAISARULE D101
 * Cloudflare Access RS256 JWT verification.
 *
 * Not connected to live HTTP routes.
 * getJwks must retrieve keys from a pinned,
 * trusted Cloudflare Access team endpoint.
 */

const crypto = require("node:crypto");

function decodeJson(value) {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9_-]+$/.test(value)
  ) {
    throw Error("INVALID_JWT_ENCODING");
  }

  return JSON.parse(
    Buffer.from(value, "base64url").toString("utf8")
  );
}

function createCloudAdminAccessJwtVerifier(options = {}) {
  if (options.enabled !== true) {
    return async () => false;
  }

  const {
    teamName,
    audience,
    allowedEmail,
    getJwks
  } = options;

  if (
    typeof teamName !== "string" ||
    !/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(teamName) ||
    typeof audience !== "string" ||
    audience.length < 8 ||
    audience.length > 256 ||
    typeof allowedEmail !== "string" ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(allowedEmail) ||
    typeof getJwks !== "function"
  ) {
    throw Error("ACCESS_VERIFIER_CONFIG_REQUIRED");
  }

  const issuer =
    "https://" + teamName + ".cloudflareaccess.com";

  const authorizedEmail = allowedEmail.toLowerCase();

  return async function verifyAccess(req) {
    try {
      const jwt =
        req?.headers?.["cf-access-jwt-assertion"];

      if (
        typeof jwt !== "string" ||
        jwt.length > 8192
      ) {
        return false;
      }

      const segments = jwt.split(".");

      if (segments.length !== 3) return false;

      const [encodedHeader, encodedPayload, encodedSig] =
        segments;

      const header = decodeJson(encodedHeader);
      const payload = decodeJson(encodedPayload);

      if (
        !header ||
        header.alg !== "RS256" ||
        typeof header.kid !== "string" ||
        header.kid.length < 1 ||
        header.kid.length > 256 ||
        header.crit !== undefined ||
        !payload ||
        payload.iss !== issuer ||
        !(
          payload.aud === audience ||
          (
            Array.isArray(payload.aud) &&
            payload.aud.includes(audience)
          )
        ) ||
        typeof payload.exp !== "number" ||
        !Number.isSafeInteger(payload.exp) ||
        typeof payload.nbf !== "number" ||
        !Number.isSafeInteger(payload.nbf) ||
        typeof payload.iat !== "number" ||
        !Number.isSafeInteger(payload.iat) ||
        typeof payload.sub !== "string" ||
        payload.sub.length < 1 ||
        typeof payload.email !== "string" ||
        payload.email.toLowerCase() !== authorizedEmail
      ) {
        return false;
      }

      const now = Math.floor(Date.now() / 1000);

      if (
        payload.exp <= now ||
        payload.nbf > now ||
        payload.iat > now ||
        payload.iat > payload.exp
      ) {
        return false;
      }

      const jwks = await getJwks();

      if (
        !jwks ||
        !Array.isArray(jwks.keys) ||
        jwks.keys.length > 100
      ) {
        return false;
      }

      const matching = jwks.keys.filter(key =>
        key &&
        key.kid === header.kid &&
        key.kty === "RSA" &&
        (key.use === undefined || key.use === "sig") &&
        (key.alg === undefined || key.alg === "RS256") &&
        typeof key.n === "string" &&
        typeof key.e === "string"
      );

      if (matching.length !== 1) return false;

      const publicKey = crypto.createPublicKey({
        key: matching[0],
        format: "jwk"
      });

      if (publicKey.asymmetricKeyType !== "rsa") {
        return false;
      }

      const data =
        encodedHeader + "." + encodedPayload;

      const signature =
        Buffer.from(encodedSig, "base64url");

      return crypto.verify(
        "RSA-SHA256",
        Buffer.from(data, "utf8"),
        publicKey,
        signature
      );
    } catch {
      return false;
    }
  };
}

module.exports = Object.freeze({
  createCloudAdminAccessJwtVerifier
});