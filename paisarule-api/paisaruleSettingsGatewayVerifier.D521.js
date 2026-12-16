"use strict";

const {
  createHmac,
  createHash,
  timingSafeEqual
} = require("node:crypto");

const DOMAIN =
  "PAISARULE_SETTINGS_GATEWAY_V1";

const ROUTES = new Set([
  "/owner/settings/business",
  "/owner/settings/branch",
  "/owner/settings/profile",
  "/owner/settings/numbering",
  "/owner/settings/gold-storage",
  "/owner/settings/gold-custody",
  "/owner/settings/gold-custody/release"
]);

const BODY_HASH_HEADER =
  "x-paisarule-settings-body-sha256";

const TIME_HEADER =
  "x-paisarule-settings-time";

const NONCE_HEADER =
  "x-paisarule-settings-nonce";

const SIGNATURE_HEADER =
  "x-paisarule-settings-signature";

const verifiedRequests = new WeakMap();

function sha256(buffer) {

  return createHash("sha256")
    .update(buffer)
    .digest("hex");

}

function createSettingsGatewayVerifier({

  secretHex,

  nonceAdmission,

  now = Date.now

} = {}) {

  if (
    typeof secretHex !== "string" ||
    !/^[a-f0-9]{64}$/i.test(secretHex)
  ) {
    throw Error(
      "SETTINGS_GATEWAY_SECRET_REQUIRED"
    );
  }

  if (
    !nonceAdmission ||
    typeof nonceAdmission.admit !== "function"
  ) {
    throw Error(
      "ATOMIC_DATABASE_NONCE_ADMISSION_REQUIRED"
    );
  }

  const secret =
    Buffer.from(secretHex,"hex");

  async function verifyGateway(req) {

    verifiedRequests.delete(req);

    if (
      !ROUTES.has(req.url) ||
      !["GET","PUT"].includes(req.method) ||
      (
        req.url === "/owner/settings/gold-custody" &&
        req.method !== "GET"
      ) ||
      (
        req.url === "/owner/settings/gold-custody/release" &&
        req.method !== "PUT"
      )
    ) {
      return false;
    }

    const headers = req.headers ?? {};

    const authorization =
      headers.authorization;

    const timestamp =
      headers[TIME_HEADER];

    const nonce =
      headers[NONCE_HEADER];

    const signature =
      headers[SIGNATURE_HEADER];

    const bodyHash =
      headers[BODY_HASH_HEADER];

    if (
      typeof authorization !== "string" ||
      !/^Bearer [a-f0-9]{64}$/.test(authorization) ||
      typeof timestamp !== "string" ||
      !/^\d{13}$/.test(timestamp) ||
      typeof nonce !== "string" ||
      !/^[a-f0-9]{32}$/.test(nonce) ||
      typeof signature !== "string" ||
      !/^[a-f0-9]{64}$/.test(signature) ||
      typeof bodyHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(bodyHash)
    ) {
      return false;
    }

    if (
      !Array.isArray(req.rawHeaders) ||
      req.rawHeaders.length % 2 !== 0
    ) {
      return false;
    }

    const protectedHeaders = new Set([
      "authorization",
      TIME_HEADER,
      NONCE_HEADER,
      SIGNATURE_HEADER,
      BODY_HASH_HEADER
    ]);

    const seen = new Set();

    for (
      let i=0;
      i<req.rawHeaders.length;
      i+=2
    ) {

      const name =
        String(req.rawHeaders[i]).toLowerCase();

      if (!protectedHeaders.has(name)) {
        continue;
      }

      if (
        seen.has(name) ||
        req.rawHeaders[i+1] !== headers[name]
      ) {
        return false;
      }

      seen.add(name);

    }

    if (
      seen.size !== protectedHeaders.size
    ) {
      return false;
    }

    const current = now();

    if (
      !Number.isFinite(current) ||
      Math.abs(
        current-Number(timestamp)
      ) > 30000
    ) {
      return false;
    }

    if (
      req.method === "GET" &&
      (
        bodyHash !== sha256(Buffer.alloc(0)) ||
        headers["transfer-encoding"] !== undefined ||
        (
          headers["content-length"] !== undefined &&
          headers["content-length"] !== "0"
        )
      )
    ) {
      return false;
    }

    const canonical = JSON.stringify([

      DOMAIN,

      req.method,

      req.url,

      authorization,

      timestamp,

      nonce,

      bodyHash

    ]);

    const expected = createHmac(
      "sha256",secret
    ).update(
      canonical,"utf8"
    ).digest();

    if (
      !timingSafeEqual(
        expected,
        Buffer.from(signature,"hex")
      )
    ) {
      return false;
    }

    const nonceKey = createHmac(
      "sha256",secret
    ).update(
      DOMAIN+"\0NONCE\0"
    ).update(
      nonce,"utf8"
    ).digest("hex");

    try {

      const admitted =
        await nonceAdmission.admit({

          nonceKey,

          signedTimestamp:
            Math.floor(
              Number(timestamp)/1000
            ),

          maxClockSkewSeconds:30,

          ttlSeconds:90

        });

      if (admitted !== true) {
        return false;
      }

      verifiedRequests.set(
        req,
        Object.freeze({
          method:req.method,
          path:req.url,
          bodyHash
        })
      );

      return true;

    } catch {

      return false;

    }
  }

  function verifyRequestBody(req,buffer) {

    const verification =
      verifiedRequests.get(req);

    if (
      !verification ||
      verification.method !== req.method ||
      verification.path !== req.url ||
      !Buffer.isBuffer(buffer)
    ) {
      return false;
    }

    return timingSafeEqual(

      Buffer.from(
        verification.bodyHash,"hex"
      ),

      Buffer.from(
        sha256(buffer),"hex"
      )

    );
  }

  return Object.freeze({

    verifyGateway,

    verifyRequestBody

  });
}

module.exports = Object.freeze({

  createSettingsGatewayVerifier

});