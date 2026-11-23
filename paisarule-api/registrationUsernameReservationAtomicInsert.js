"use strict";

const {
  validateUsername
} = require("./registrationUsernameAvailability");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/*
 * Internal transaction participant only.
 * Caller owns BEGIN, COMMIT and ROLLBACK.
 * Must use the Final Save PostgreSQL client.
 * SQLSTATE 23505 propagates to the caller.
 */
async function insertRegistrationUsernameReservation({
  client,
  registrationIntentId,
  username
} = {}) {
  if (!client || typeof client.query !== "function") {
    throw new TypeError("INVALID_DB_CLIENT");
  }

  if (
    typeof registrationIntentId !== "string" ||
    !UUID.test(registrationIntentId)
  ) {
    return Object.freeze({
      status: "INVALID_REGISTRATION_REFERENCE"
    });
  }

  const checked = validateUsername(username);

  if (
    !checked.valid ||
    checked.username !== username
  ) {
    return Object.freeze({
      status: "INVALID_USERNAME"
    });
  }

  const intent = registrationIntentId.toLowerCase();

  const result = await client.query(
    `INSERT INTO public.paisarule_owner_username_reservations (
       username,
       registration_intent_id,
       reservation_status
     )
     VALUES ($1, $2, 'PENDING')
     RETURNING username, registration_intent_id, reservation_status`,
    [checked.username, intent]
  );

  if (
    !result ||
    result.rowCount !== 1 ||
    !Array.isArray(result.rows) ||
    result.rows.length !== 1 ||
    result.rows[0].username !== checked.username ||
    result.rows[0].registration_intent_id !== intent ||
    result.rows[0].reservation_status !== "PENDING"
  ) {
    throw new Error("USERNAME_RESERVATION_INSERT_CONFLICT");
  }

  return Object.freeze({
    status: "RESERVED",
    registrationIntentId: intent
  });
}

module.exports = Object.freeze({
  insertRegistrationUsernameReservation
});