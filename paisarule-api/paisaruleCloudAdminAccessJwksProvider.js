"use strict";

/*
 * PAISARULE D102
 * Cloudflare Access trusted JWKS provider.
 * No network request until getJwks() is called.
 * Not wired to production.
 */

const TEAM =
  /^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/;

function createCloudAdminAccessJwksProvider(options = {}) {
  if (options.enabled !== true) {
    return async function disabled() {
      throw Error("ACCESS_JWKS_DISABLED");
    };
  }

  const teamName = options.teamName;
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  if (
    typeof teamName !== "string" ||
    !TEAM.test(teamName) ||
    typeof fetchImpl !== "function"
  ) {
    throw Error("ACCESS_JWKS_CONFIG_REQUIRED");
  }

  const url =
    "https://" + teamName +
    ".cloudflareaccess.com/cdn-cgi/access/certs";

  const ttlMs = 5 * 60 * 1000;
  let cached = null;
  let validUntil = 0;
  let inFlight = null;

  async function load() {
    const response = await fetchImpl(url, {
      method: "GET",
      redirect: "manual",
      credentials: "omit",
      signal: AbortSignal.timeout(4000),
      headers: {
        Accept: "application/json"
      }
    });

    if (
      !response ||
      response.status !== 200 ||
      !response.headers ||
      !/^application\/json\b/i.test(
        response.headers.get("content-type") || ""
      )
    ) {
      throw Error("ACCESS_JWKS_HTTP_DENIED");
    }

    const lengthHeader =
      response.headers.get("content-length");

    if (
      lengthHeader !== null &&
      (
        !/^\d+$/.test(lengthHeader) ||
        Number(lengthHeader) > 65536
      )
    ) {
      throw Error("ACCESS_JWKS_TOO_LARGE");
    }

    if (
      !response.body ||
      typeof response.body.getReader !== "function"
    ) {
      throw Error("ACCESS_JWKS_BODY_REQUIRED");
    }

    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;

    try {
      while (true) {
        const item = await reader.read();

        if (item.done) break;

        if (!(item.value instanceof Uint8Array)) {
          throw Error("ACCESS_JWKS_INVALID_BODY");
        }

        total += item.value.byteLength;

        if (total > 65536) {
          throw Error("ACCESS_JWKS_TOO_LARGE");
        }

        chunks.push(Buffer.from(item.value));
      }
    } finally {
      reader.releaseLock();
    }

    const json = JSON.parse(
      Buffer.concat(chunks).toString("utf8")
    );

    if (
      !json ||
      !Array.isArray(json.keys) ||
      json.keys.length < 1 ||
      json.keys.length > 10
    ) {
      throw Error("ACCESS_JWKS_INVALID");
    }

    const keys = json.keys.map(key => {
      if (
        !key ||
        key.kty !== "RSA" ||
        typeof key.kid !== "string" ||
        key.kid.length < 1 ||
        key.kid.length > 256 ||
        typeof key.n !== "string" ||
        !/^[A-Za-z0-9_-]{100,1200}$/.test(key.n) ||
        typeof key.e !== "string" ||
        !/^[A-Za-z0-9_-]{2,16}$/.test(key.e) ||
        (key.alg !== undefined && key.alg !== "RS256") ||
        (key.use !== undefined && key.use !== "sig")
      ) {
        throw Error("ACCESS_JWKS_KEY_INVALID");
      }

      return Object.freeze({
        kty: "RSA",
        kid: key.kid,
        n: key.n,
        e: key.e,
        alg: "RS256",
        use: "sig"
      });
    });

    if (new Set(keys.map(k => k.kid)).size !== keys.length) {
      throw Error("ACCESS_JWKS_DUPLICATE_KID");
    }

    return Object.freeze({
      keys: Object.freeze(keys)
    });
  }

  return async function getJwks() {
    if (cached && Date.now() < validUntil) {
      return cached;
    }

    if (!inFlight) {
      inFlight = load();
    }

    try {
      const result = await inFlight;

      cached = result;
      validUntil = Date.now() + ttlMs;

      return result;
    } finally {
      inFlight = null;
    }
  };
}

module.exports = Object.freeze({
  createCloudAdminAccessJwksProvider
});