"use strict";

const { randomUUID } = require("node:crypto");

const {
  createRegistrationIntentCredential
} = require("./registrationIntentAuth");

/*
 * INTERNAL SERVER-SIDE SERVICE ONLY.
 *
 * Owns its PostgreSQL transaction. Do not call inside
 * another transaction.
 *
 * bearerToken is confidential. The eventual authenticated
 * HTTPS ingress may transfer it once to the requesting
 * client, but must never log it or persist plaintext.
 *
 * This service does NOT issue OTPs, send email,
 * approve businesses or create Owner sessions.
 */

async function createRegistrationIntentAtomic({
  client,
  email,
  tokenSecret
}) {
  if (!client || typeof client.query !== "function") {
    throw new TypeError("INVALID_DB_CLIENT");
  }

  if (typeof email !== "string") {
    return { status: "INVALID_GMAIL" };
  }

  const gmail = email.trim().toLowerCase();

  if (
    gmail.length > 254 ||
    !/^[a-z0-9._%+-]+@gmail\.com$/.test(gmail)
  ) {
    return { status: "INVALID_GMAIL" };
  }

  if (
    typeof tokenSecret !== "string" ||
    Buffer.byteLength(tokenSecret, "utf8") < 32
  ) {
    throw new Error("INTENT_AUTH_SECRET_NOT_CONFIGURED");
  }

  const registrationIntentId = randomUUID();

  const credential = createRegistrationIntentCredential({
    registrationIntentId,
    email: gmail,
    tokenSecret
  });

  await client.query("BEGIN");
  let open = true;

  try {
    const inserted = await client.query(
      `INSERT INTO paisarule_registration_intents (
         registration_intent_id,
         email,
         token_digest,
         expires_at
       )
       VALUES (
         $1, $2, $3,
         NOW() + INTERVAL '15 minutes'
       )
       RETURNING registration_intent_id, email`,
      [
        credential.registrationIntentId,
        credential.email,
        credential.tokenDigest
      ]
    );

    if (
      !inserted ||
      inserted.rowCount !== 1 ||
      !Array.isArray(inserted.rows) ||
      inserted.rows.length !== 1 ||
      inserted.rows[0].registration_intent_id !==
        credential.registrationIntentId ||
      inserted.rows[0].email !== credential.email
    ) {
      throw new Error("INTENT_INSERT_CONFLICT");
    }

    await client.query("COMMIT");
    open = false;

    // Confidential: only the future secure ingress
    // may transmit the bearer token to its client.
    return Object.freeze({
      status: "CREATED",
      registrationIntentId: credential.registrationIntentId,
      email: credential.email,
      bearerToken: credential.bearerToken,
      expiresInSeconds: 900
    });
  } catch (error) {
    if (open) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Preserve the original database failure.
      }
    }
    throw error;
  }
}

module.exports = Object.freeze({
  createRegistrationIntentAtomic
});