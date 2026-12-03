"use strict";

const {
  createHmac,
  timingSafeEqual
} = require("node:crypto");

const { normalizeGmail } =
  require("./registrationOtpVerification");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const TOKEN = /^[a-f0-9]{64}$/;

const DENIED = Object.freeze({
  status: "RECOVERY_DENIED"
});

function validTime(value) {
  if (
    value === null ||
    value === undefined ||
    (
      typeof value !== "string" &&
      !(value instanceof Date)
    )
  ) {
    return null;
  }

  const time = new Date(value).getTime();

  return Number.isSafeInteger(time) &&
    time >= 0
    ? time
    : null;
}

/*
 * INTERNAL RECOVERY AUTHORIZATION ONLY.
 *
 * Caller must own a PostgreSQL transaction
 * and follow the existing Gmail lock order.
 *
 * A successful result is NOT authorization
 * to create a new application.
 *
 * Application, OTP and profile matching
 * must still be performed separately.
 *
 * Never return tokens or digests.
 */

async function authorizeConsumedIntentRecovery({
  client,
  registrationIntentId,
  email,
  bearerToken,
  tokenSecret
} = {}) {
  if (
    !client ||
    typeof client.query !== "function"
  ) {
    throw new Error("INVALID_DB_CLIENT");
  }

  if (
    typeof tokenSecret !== "string" ||
    Buffer.byteLength(tokenSecret, "utf8") < 32
  ) {
    throw new Error(
      "INTENT_AUTH_SECRET_NOT_CONFIGURED"
    );
  }

  const gmail = normalizeGmail(email);

  if (
    !gmail ||
    typeof registrationIntentId !== "string" ||
    !UUID.test(registrationIntentId) ||
    typeof bearerToken !== "string" ||
    !TOKEN.test(bearerToken)
  ) {
    return DENIED;
  }

  const intent =
    registrationIntentId.toLowerCase();

  const candidate = createHmac(
    "sha256",
    tokenSecret
  )
    .update("paisarule-intent-auth-v1\0")
    .update(intent)
    .update("\0")
    .update(gmail)
    .update("\0")
    .update(bearerToken)
    .digest("hex");

  const result = await client.query(
    `SELECT registration_intent_id,
            email,
            token_digest,
            expires_at,
            revoked_at,
            consumed_at,
            clock_timestamp() AS database_now
     FROM paisarule_registration_intents
     WHERE registration_intent_id = $1
       AND email = $2
     FOR UPDATE`,
    [intent, gmail]
  );

  if (
    !result ||
    !Array.isArray(result.rows)
  ) {
    throw new Error(
      "INVALID_RECOVERY_QUERY_RESULT"
    );
  }

  if (result.rows.length === 0) {
    return DENIED;
  }

  if (result.rows.length !== 1) {
    throw new Error(
      "DUPLICATE_RECOVERY_ROWS"
    );
  }

  const row = result.rows[0];

  if (
    row.registration_intent_id !== intent ||
    row.email !== gmail
  ) {
    throw new Error(
      "RECOVERY_SCOPE_MISMATCH"
    );
  }

  if (
    typeof row.token_digest !== "string" ||
    !TOKEN.test(row.token_digest)
  ) {
    throw new Error(
      "INVALID_STORED_TOKEN_DIGEST"
    );
  }

  if (!timingSafeEqual(
    Buffer.from(row.token_digest, "hex"),
    Buffer.from(candidate, "hex")
  )) {
    return DENIED;
  }

  if (
    row.revoked_at !== null ||
    row.consumed_at === null ||
    row.consumed_at === undefined
  ) {
    return DENIED;
  }

  const consumed = validTime(row.consumed_at);
  const expires = validTime(row.expires_at);
  const now = validTime(row.database_now);

  if (
    consumed === null ||
    expires === null ||
    now === null
  ) {
    return DENIED;
  }

  if (
    now >= expires ||
    consumed >= expires ||
    consumed > now
  ) {
    return DENIED;
  }

  return Object.freeze({
    status: "RECOVERY_AUTHORIZED",
    registrationIntentId: intent,
    email: gmail
  });
}

module.exports = Object.freeze({
  authorizeConsumedIntentRecovery
});