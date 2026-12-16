"use strict";

// PAISARULE D521-R28
// Dedicated Loan Draft gateway signature contract.
// The signing key exists only at trusted servers.
// Device time and unsigned IP headers are not trusted.
// Timestamp and replay decisions belong to PostgreSQL.

const {
  createHash,
  createHmac,
  timingSafeEqual
} = require("node:crypto");

const {isIP} = require("node:net");

const DOMAIN =
  "PAISARULE_LOAN_DRAFT_GATEWAY_V1";

const HOST = "api.paisarule.com";

const ORIGIN = "https://paisarule.com";

const ROUTES = Object.freeze([
    "/owner/storage/collections/save",
    "/owner/storage/collections/list",
    "/owner/storage/collections/recover",
    "/owner/storage/collections/quote",
  "/owner/storage/loans/draft/create",
  "/owner/storage/loans/draft/save",
  "/owner/storage/loans/draft/get",
  "/owner/storage/loans/draft/list", "/owner/storage/loans/draft/rejected", "/owner/storage/loans/draft/commit", "/owner/storage/loans/draft/recover", "/owner/storage/loans/draft/history", "/owner/storage/loans/draft/details", "/owner/storage/loans/draft/portfolio", "/owner/storage/loans/draft/confirmations", "/owner/storage/loans/draft/document-upload", "/owner/storage/loans/draft/document-download", "/owner/storage/loans/draft/document-recovery", "/owner/storage/loans/draft/document-preview", "/owner/storage/loans/draft/document-remove", "/owner/storage/loans/draft/reject"
]);

const MAX_BODY_BYTES = 2101248;

const MAX_CLOCK_SKEW_SECONDS = 30;

const NONCE_TTL_SECONDS = 90;

function sha256(value) {

  return createHash("sha256")
    .update(value)
    .digest("hex");
}

function validInput(input) {

  return Boolean(

    input &&
    typeof input === "object" &&

    input.method === "POST" &&

    ROUTES.includes(input.path) &&

    input.host === HOST &&

    input.origin === ORIGIN &&

    input.contentType ===
      "application/json" &&

    typeof input.ip === "string" &&

    input.ip.length <= 45 &&

    input.ip === input.ip.trim() &&

    isIP(input.ip) !== 0 &&

    typeof input.timestamp === "string" &&

    /^[0-9]{10}$/.test(input.timestamp) &&

    typeof input.nonce === "string" &&

    /^[a-f0-9]{32}$/.test(input.nonce) &&

    Buffer.isBuffer(input.body) &&

    input.body.length > 0 &&

    input.body.length <= (input.path.startsWith("/owner/storage/collections/")?32768:((input.path.endsWith("/rejected") || input.path.endsWith("/commit") || input.path.endsWith("/recover") || input.path.endsWith("/history") || input.path.endsWith("/details") || input.path.endsWith("/portfolio") || input.path.endsWith("/confirmations") || input.path.endsWith("/document-download") || input.path.endsWith("/document-recovery") || input.path.endsWith("/document-preview") || input.path.endsWith("/document-remove")) ?1024:(input.path==="/owner/storage/loans/draft/reject"?8192:(input.path==="/owner/storage/loans/draft/document-upload"?11206656:MAX_BODY_BYTES)))) &&

    typeof input.authorization === "string" &&
    /^Bearer [a-f0-9]{64}$/.test(input.authorization)
  );
}

function canonicalPayload(input) {

  return JSON.stringify([
    DOMAIN,
    input.method,
    input.path,
    input.host,
    input.origin,
    input.contentType,
    input.ip,
    input.timestamp,
    input.nonce,
    sha256(input.body),
    sha256(input.authorization)
  ]);
}

function createLoanSignedGatewayCore({
  secret,
  nonceAdmission
} = {}) {

  if (
    !Buffer.isBuffer(secret) ||
    secret.length !== 32
  ) {
    throw Error(
      "LOAN_GATEWAY_SECRET_REQUIRED"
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

  const key = Buffer.from(secret);

  function sign(input) {

    if (!validInput(input)) {
      throw Error("INVALID_LOAN_GATEWAY_INPUT");
    }

    return createHmac("sha256",key)
      .update(canonicalPayload(input),"utf8")
      .digest("hex");
  }

  async function verify(input,signature) {

    try {

      if (
        !validInput(input) ||
        typeof signature !== "string" ||
        !/^[a-f0-9]{64}$/.test(signature)
      ) {
        return null;
      }

      const snapshot = Object.freeze({
        method:input.method,
        path:input.path,
        host:input.host,
        origin:input.origin,
        contentType:input.contentType,
        ip:input.ip,
        timestamp:input.timestamp,
        nonce:input.nonce,
        body:Buffer.from(input.body),
        authorization:input.authorization
      });

      const expected = Buffer.from(
        sign(snapshot),"hex"
      );

      const supplied = Buffer.from(
        signature,"hex"
      );

      if (
        !timingSafeEqual(
          expected,
          supplied
        )
      ) {
        return null;
      }

      // No database admission call occurs
      // before successful signature verification.

      const nonceKey = createHmac(
        "sha256",key
      )
        .update(DOMAIN+"\0NONCE\0")
        .update(snapshot.nonce,"utf8")
        .digest("hex");

      const signedTimestamp =
        Number(snapshot.timestamp);

      if (
        !Number.isSafeInteger(
          signedTimestamp
        )
      ) {
        return null;
      }

      // This dependency must atomically enforce
      // DB-clock freshness and nonce uniqueness.
      // No local clock or memory fallback.

      const admitted =
        await nonceAdmission.admit({
          nonceKey,
          signedTimestamp,
          maxClockSkewSeconds:
            MAX_CLOCK_SKEW_SECONDS,
          ttlSeconds:
            NONCE_TTL_SECONDS
        });

      if (admitted !== true) {
        return null;
      }

      return Object.freeze({
        verifiedIp:snapshot.ip,
        method:snapshot.method,
        path:snapshot.path,
        host:snapshot.host,
        origin:snapshot.origin,
        contentType:snapshot.contentType,
        body:Buffer.from(snapshot.body),
        authorization:snapshot.authorization
      });

    } catch {

      return null;
    }
  }

  return Object.freeze({
    sign,
    verify
  });
}

module.exports = Object.freeze({
  DOMAIN,
  HOST,
  ORIGIN,
  ROUTES,
  MAX_BODY_BYTES,
  MAX_CLOCK_SKEW_SECONDS,
  NONCE_TTL_SECONDS,
  createLoanSignedGatewayCore
});