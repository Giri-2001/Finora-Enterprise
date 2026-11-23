"use strict";

const {
  randomBytes,
  createHmac,
  timingSafeEqual
} = require("node:crypto");

const { normalizeGmail } =
  require("./registrationOtpVerification");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const TOKEN = /^[a-f0-9]{64}$/;
const DIGEST = /^[a-f0-9]{64}$/;

function validateSecret(secret) {
  if (typeof secret !== "string" ||
      Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("INTENT_AUTH_SECRET_NOT_CONFIGURED");
  }
}

function validateScope(registrationIntentId, email) {
  const gmail = normalizeGmail(email);

  if (!gmail ||
      typeof registrationIntentId !== "string" ||
      !UUID.test(registrationIntentId)) {
    return null;
  }

  return {
    registrationIntentId: registrationIntentId.toLowerCase(),
    gmail
  };
}

function tokenDigest({
  registrationIntentId,
  email,
  token,
  tokenSecret
}) {
  validateSecret(tokenSecret);

  const scope = validateScope(registrationIntentId, email);

  if (!scope ||
      typeof token !== "string" ||
      !TOKEN.test(token)) {
    throw new Error("INVALID_INTENT_AUTH_INPUT");
  }

  return createHmac("sha256", tokenSecret)
    .update("paisarule-intent-auth-v1\0")
    .update(scope.registrationIntentId)
    .update("\0")
    .update(scope.gmail)
    .update("\0")
    .update(token)
    .digest("hex");
}

/*
 * Server-only credential creation.
 *
 * Caller creates a server-issued registration UUID,
 * stores only tokenDigest, and securely transfers
 * the one-time bearerToken to the intended client.
 *
 * Never log bearerToken or tokenSecret.
 */
function createRegistrationIntentCredential({
  registrationIntentId,
  email,
  tokenSecret
}) {
  validateSecret(tokenSecret);

  const scope = validateScope(
    registrationIntentId,
    email
  );

  if (!scope) {
    throw new Error("INVALID_REGISTRATION_INTENT");
  }

  const bearerToken = randomBytes(32).toString("hex");

  // IMPORTANT: tokenDigest requires "email",
  // not the internal property named "gmail".
  const digest = tokenDigest({
    registrationIntentId: scope.registrationIntentId,
    email: scope.gmail,
    token: bearerToken,
    tokenSecret
  });

  return {
    registrationIntentId: scope.registrationIntentId,
    email: scope.gmail,
    bearerToken,
    tokenDigest: digest
  };
}

function databaseTime(value) {
  if (value === null || value === undefined) {
    throw new Error("INVALID_DATABASE_TIME");
  }

  const time = new Date(value).getTime();

  if (!Number.isSafeInteger(time) || time < 0) {
    throw new Error("INVALID_DATABASE_TIME");
  }

  return time;
}

/*
 * INTERNAL TRANSACTION HELPER ONLY.
 *
 * Required before this helper:
 * 1. Caller begins transaction.
 * 2. Caller acquires Gmail advisory lock.
 * 3. Caller locks Gmail security row.
 *
 * This helper locks intent row FOR UPDATE.
 *
 * Caller must use same PostgreSQL client
 * and explicitly COMMIT or ROLLBACK.
 *
 * Never expose directly as HTTP authorization.
 */
async function authorizeRegistrationIntent({
  client,
  registrationIntentId,
  email,
  bearerToken,
  tokenSecret
}) {
  if (!client || typeof client.query !== "function") {
    throw new Error("INVALID_DB_CLIENT");
  }

  validateSecret(tokenSecret);

  const scope = validateScope(
    registrationIntentId,
    email
  );

  if (!scope ||
      typeof bearerToken !== "string" ||
      !TOKEN.test(bearerToken)) {
    return { status: "INVALID_REQUEST" };
  }

  // Same explicit property mapping as issuance.
  const candidate = tokenDigest({
    registrationIntentId: scope.registrationIntentId,
    email: scope.gmail,
    token: bearerToken,
    tokenSecret
  });

  const selected = await client.query(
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
    [scope.registrationIntentId, scope.gmail]
  );

  if (!selected || !Array.isArray(selected.rows)) {
    throw new Error("INVALID_INTENT_QUERY_RESULT");
  }

  if (selected.rows.length === 0) {
    return { status: "UNAUTHORIZED" };
  }

  if (selected.rows.length !== 1) {
    throw new Error("DUPLICATE_INTENT_ROWS");
  }

  const row = selected.rows[0];

  if (row.registration_intent_id !==
        scope.registrationIntentId ||
      row.email !== scope.gmail) {
    throw new Error("INTENT_SCOPE_MISMATCH");
  }

  if (typeof row.token_digest !== "string" ||
      !DIGEST.test(row.token_digest)) {
    throw new Error("INVALID_STORED_TOKEN_DIGEST");
  }

  const expected = Buffer.from(row.token_digest, "hex");
  const actual = Buffer.from(candidate, "hex");

  if (!timingSafeEqual(expected, actual)) {
    return { status: "UNAUTHORIZED" };
  }

  if (row.revoked_at != null) {
    return { status: "REVOKED" };
  }

  if (row.consumed_at != null) {
    return { status: "CONSUMED" };
  }

  if (databaseTime(row.database_now) >=
      databaseTime(row.expires_at)) {
    return { status: "EXPIRED" };
  }

  return {
    status: "AUTHORIZED",
    registrationIntentId: scope.registrationIntentId,
    email: scope.gmail
  };
}

module.exports = {
  createRegistrationIntentCredential,
  authorizeRegistrationIntent
};