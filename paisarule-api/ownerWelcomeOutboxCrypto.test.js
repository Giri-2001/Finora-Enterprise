"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
  encryptWelcomePayload,
  decryptWelcomePayload
} = require("./ownerWelcomeOutboxCrypto");

const id =
  "123e4567-e89b-42d3-a456-426614174000";

const otherId =
  "123e4567-e89b-42d3-a456-426614174001";

const key = crypto.randomBytes(32);

const payload = {
  registrationIntentId: id,
  setupUrl:
    "https://paisarule.com/setup?token=private-example",
  recipientEmail: "owner@gmail.com",
  expiresAt: "2030-01-01T00:00:00.000Z"
};

function encrypt(input = payload) {
  return encryptWelcomePayload({
    key,
    keyId: "key1",
    payload: input
  });
}

function decrypt(envelope, overrides = {}) {
  return decryptWelcomePayload({
    key,
    registrationIntentId: id,
    envelope,
    expectedKeyId: "key1",
    now: new Date("2029-01-01T00:00:00.000Z"),
    ...overrides
  });
}

test("valid payload encrypts and decrypts", () => {
  const envelope = encrypt();
  const result = decrypt(envelope);

  assert.deepEqual(result, payload);
});

test("ciphertext does not contain plaintext setup URL", () => {
  const envelope = encrypt();

  assert.ok(
    !JSON.stringify(envelope).includes(
      "private-example"
    )
  );
});

test("two encryptions use different nonces", () => {
  const a = encrypt();
  const b = encrypt();

  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.ciphertext, b.ciphertext);
});

test("different registration ID cannot decrypt", () => {
  const envelope = encrypt();

  assert.throws(
    () => decrypt(envelope, {
      registrationIntentId: otherId
    }),
    /OUTBOX_DECRYPTION_OR_VALIDATION_FAILED/
  );
});

test("modified ciphertext fails authentication", () => {
  const envelope = encrypt();

  const altered = {
    ...envelope,
    ciphertext:
      (envelope.ciphertext[0] === "A" ? "B" : "A") +
      envelope.ciphertext.slice(1)
  };

  assert.throws(
    () => decrypt(altered),
    /OUTBOX_DECRYPTION_OR_VALIDATION_FAILED/
  );
});

test("wrong key cannot decrypt", () => {
  const envelope = encrypt();

  assert.throws(
    () => decrypt(envelope, {
      key: crypto.randomBytes(32)
    }),
    /OUTBOX_DECRYPTION_OR_VALIDATION_FAILED/
  );
});

test("wrong key identifier is rejected", () => {
  const envelope = encrypt();

  assert.throws(
    () => decrypt(envelope, {
      expectedKeyId: "key2"
    }),
    /OUTBOX_ENVELOPE_INVALID/
  );
});

test("expired invitation cannot be delivered", () => {
  const envelope = encrypt();

  assert.throws(
    () => decrypt(envelope, {
      now: new Date("2030-01-02T00:00:00.000Z")
    }),
    /OUTBOX_DECRYPTION_OR_VALIDATION_FAILED/
  );
});

test("invalid encryption key is rejected", () => {
  assert.throws(
    () => encryptWelcomePayload({
      key: Buffer.alloc(16),
      keyId: "key1",
      payload
    }),
    /OUTBOX_KEY_INVALID/
  );
});

test("non HTTPS setup URL is rejected", () => {
  assert.throws(
    () => encrypt({
      ...payload,
      setupUrl: "http://paisarule.com/setup"
    }),
    /OUTBOX_SETUP_URL_INVALID/
  );
});

test("external setup URL is rejected", () => {
  assert.throws(
    () => encrypt({
      ...payload,
      setupUrl: "https://other.example/setup"
    }),
    /OUTBOX_SETUP_URL_INVALID/
  );
});