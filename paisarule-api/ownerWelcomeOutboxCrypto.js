"use strict";

/*
 * PAISARULE D510
 *
 * AES-256-GCM encrypted Welcome Outbox payload.
 *
 * Source-only security component.
 * No database writes.
 * No production keys.
 * No HTTP endpoints.
 *
 * Key material must come from a trusted server-side
 * secret manager and must never reach the browser.
 *
 * The registration ID is authenticated as AAD.
 * Decryption refuses a different registration ID.
 *
 * Durable persistence and atomic issuance/outbox
 * creation are NOT implemented by this module.
 */

const crypto = require("node:crypto");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GMAIL =
  /^[^@\s]+@gmail\.com$/i;

function validateKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error("OUTBOX_KEY_INVALID");
  }
}

function validateId(id) {
  if (typeof id !== "string" || !UUID.test(id)) {
    throw new Error("OUTBOX_REGISTRATION_ID_INVALID");
  }
}

function aadFor(id) {
  return Buffer.from(
    "PAISARULE_WELCOME_OUTBOX_V1:" + id,
    "utf8"
  );
}

function validatePayload(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("OUTBOX_PAYLOAD_INVALID");
  }

  validateId(payload.registrationIntentId);

  if (
    typeof payload.setupUrl !== "string" ||
    payload.setupUrl.length > 4096 ||
    typeof payload.recipientEmail !== "string" ||
    !GMAIL.test(payload.recipientEmail) ||
    typeof payload.expiresAt !== "string"
  ) {
    throw new Error("OUTBOX_PAYLOAD_INVALID");
  }

  let url;

  try {
    url = new URL(payload.setupUrl);
  } catch {
    throw new Error("OUTBOX_SETUP_URL_INVALID");
  }

  if (
    url.protocol !== "https:" ||
    url.hostname !== "paisarule.com" ||
    url.username !== "" ||
    url.password !== ""
  ) {
    throw new Error("OUTBOX_SETUP_URL_INVALID");
  }

  const expiry = Date.parse(payload.expiresAt);

  if (
    !Number.isFinite(expiry) ||
    new Date(expiry).toISOString() !== payload.expiresAt
  ) {
    throw new Error("OUTBOX_EXPIRY_INVALID");
  }
}

function encryptWelcomePayload({
  key,
  keyId,
  payload
} = {}) {
  validateKey(key);
  validatePayload(payload);

  if (
    typeof keyId !== "string" ||
    !/^[a-zA-Z0-9_-]{1,32}$/.test(keyId)
  ) {
    throw new Error("OUTBOX_KEY_ID_INVALID");
  }

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    key,
    iv
  );

  cipher.setAAD(aadFor(payload.registrationIntentId));

  const plaintext = Buffer.from(
    JSON.stringify({
      registrationIntentId:
        payload.registrationIntentId,
      setupUrl: payload.setupUrl,
      recipientEmail: payload.recipientEmail,
      expiresAt: payload.expiresAt
    }),
    "utf8"
  );

  try {
    const encrypted = Buffer.concat([
      cipher.update(plaintext),
      cipher.final()
    ]);

    return Object.freeze({
      version: 1,
      keyId,
      iv: iv.toString("base64url"),
      ciphertext: encrypted.toString("base64url"),
      tag: cipher.getAuthTag().toString("base64url")
    });
  } finally {
    plaintext.fill(0);
  }
}

function decryptWelcomePayload({
  key,
  registrationIntentId,
  envelope,
  expectedKeyId,
  now = new Date()
} = {}) {
  validateKey(key);
  validateId(registrationIntentId);

  if (
    !envelope ||
    envelope.version !== 1 ||
    envelope.keyId !== expectedKeyId ||
    typeof expectedKeyId !== "string" ||
    !/^[a-zA-Z0-9_-]{1,32}$/.test(expectedKeyId)
  ) {
    throw new Error("OUTBOX_ENVELOPE_INVALID");
  }

  let iv;
  let tag;
  let ciphertext;

  try {
    iv = Buffer.from(envelope.iv, "base64url");
    tag = Buffer.from(envelope.tag, "base64url");
    ciphertext = Buffer.from(
      envelope.ciphertext,
      "base64url"
    );
  } catch {
    throw new Error("OUTBOX_ENVELOPE_INVALID");
  }

  if (
    iv.length !== 12 ||
    tag.length !== 16 ||
    ciphertext.length < 1 ||
    ciphertext.length > 8192
  ) {
    throw new Error("OUTBOX_ENVELOPE_INVALID");
  }

  let plaintext;

  try {
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      key,
      iv
    );

    decipher.setAAD(aadFor(registrationIntentId));
    decipher.setAuthTag(tag);

    plaintext = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final()
    ]);

    const payload = JSON.parse(
      plaintext.toString("utf8")
    );

    validatePayload(payload);

    if (
      payload.registrationIntentId !==
      registrationIntentId
    ) {
      throw new Error("OUTBOX_ID_MISMATCH");
    }

    if (
      !(now instanceof Date) ||
      !Number.isFinite(now.getTime()) ||
      Date.parse(payload.expiresAt) <= now.getTime()
    ) {
      throw new Error("OUTBOX_EXPIRED");
    }

    return Object.freeze({
      registrationIntentId:
        payload.registrationIntentId,
      setupUrl: payload.setupUrl,
      recipientEmail: payload.recipientEmail,
      expiresAt: payload.expiresAt
    });
  } catch {
    throw new Error(
      "OUTBOX_DECRYPTION_OR_VALIDATION_FAILED"
    );
  } finally {
    if (plaintext) plaintext.fill(0);
  }
}

module.exports = Object.freeze({
  encryptWelcomePayload,
  decryptWelcomePayload
});