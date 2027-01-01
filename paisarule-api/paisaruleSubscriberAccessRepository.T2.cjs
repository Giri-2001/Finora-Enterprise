"use strict";

const {
  normalizePolicy,
  evaluateSubscriberAccess
} = require("./paisaruleSubscriberAccessPolicy.T2.cjs");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const OWNER_FROM = `
  FROM public.paisarule_owner_credentials c

  JOIN public.paisarule_registration_applications a
    ON a.registration_intent_id=c.registration_intent_id

  JOIN public.paisarule_registration_application_profiles p
    ON p.registration_intent_id=c.registration_intent_id

  JOIN public.paisarule_owner_username_reservations u
    ON u.registration_intent_id=c.registration_intent_id
   AND u.username=p.username

  JOIN public.paisarule_businesses b
    ON b.registration_intent_id=c.registration_intent_id
   AND b.business_id=a.business_id

  JOIN public.paisarule_branches br
    ON br.registration_intent_id=c.registration_intent_id
   AND br.branch_id=a.branch_id
   AND br.business_id=b.business_id
`;

const ELIGIBLE = `
  a.approval_status IN ('APPROVED','SELF_REGISTERED')
  AND u.reservation_status='ACTIVE'
  AND b.access_status='ACTIVE'
  AND br.access_status='ACTIVE'
`;

function instant(value) {

  if (value === null || value === undefined) {
    throw Error("SUBSCRIBER_TIME_MISSING");
  }

  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    throw Error("SUBSCRIBER_TIME_INVALID");
  }

  return date.toISOString();
}

function decodePolicy(row) {

  if (row.policy_id === null) {
    return null;
  }

  if (
    typeof row.policy_id !== "string" ||
    !UUID.test(row.policy_id)
  ) {
    throw Error("SUBSCRIBER_POLICY_ID_INVALID");
  }

  return normalizePolicy({
    mode: row.mode,

    startsAt: row.starts_at === null
      ? null
      : instant(row.starts_at),

    endsAt: row.ends_at === null
      ? null
      : instant(row.ends_at)
  });
}

async function readLoginAccess(client, ownerId) {

  if (!UUID.test(ownerId || "")) {
    throw Error("SUBSCRIBER_OWNER_INVALID");
  }

  // The caller already holds the authenticated owner row lock.
  // PostgreSQL provides the authoritative current time.

  const result = await client.query(`
    SELECT
      s.registration_intent_id AS policy_id,
      s.mode,
      s.starts_at,
      s.ends_at,
      clock_timestamp() AS server_now

    FROM (SELECT $1::uuid AS owner_id) target

    LEFT JOIN public.paisarule_subscriber_access s
      ON s.registration_intent_id=target.owner_id
  `, [ownerId]);

  if (result.rowCount !== 1) {
    throw Error("SUBSCRIBER_ACCESS_UNCONFIRMED");
  }

  const row = result.rows[0];

  return evaluateSubscriberAccess(
    decodePolicy(row),
    instant(row.server_now)
  );
}

function rowToSubscriber(row) {

  const policy = decodePolicy(row);

  const effective = evaluateSubscriberAccess(
    policy,
    instant(row.server_now)
  );

  return {
    registrationIntentId: row.owner_id,
    username: row.username,
    businessName: row.business_name,
    branchName: row.branch_area,

    mode: policy?.mode || "ACTIVE",

    effectiveMode: effective.effectiveMode,

    startsAt: policy?.startsAt || null,
    endsAt: policy?.endsAt || null,

    revision: row.policy_id === null
      ? "0"
      : String(row.revision)
  };
}

const LIST_SQL = `
  SELECT
    c.registration_intent_id AS owner_id,
    p.username,
    p.business_name,
    p.branch_area,
    s.registration_intent_id AS policy_id,
    s.mode,
    s.starts_at,
    s.ends_at,
    s.revision,
    clock_timestamp() AS server_now

  ${OWNER_FROM}

  LEFT JOIN public.paisarule_subscriber_access s
    ON s.registration_intent_id=c.registration_intent_id

  WHERE ${ELIGIBLE}

  ORDER BY p.username, c.registration_intent_id
`;

async function listSubscribers(pool) {

  const client = await pool.connect();

  let committed = false;

  try {

    await client.query("BEGIN READ ONLY");

    await client.query(
      "SET LOCAL statement_timeout = '10s'"
    );

    const result = await client.query(LIST_SQL);

    const subscribers = result.rows.map(rowToSubscriber);

    await client.query("COMMIT");

    committed = true;

    return subscribers;

  } finally {

    if (!committed) {
      await client.query("ROLLBACK").catch(() => {});
    }

    client.release(committed ? undefined : true);
  }
}

function validateUpdate(input) {

  if (
    !input ||
    Array.isArray(input) ||
    typeof input !== "object" ||
    !UUID.test(input.registrationIntentId || "") ||
    typeof input.revision !== "string" ||
    !/^(0|[1-9]\d{0,18})$/.test(input.revision) ||
    BigInt(input.revision) > 9223372036854775807n
  ) {
    throw Error("INVALID_SUBSCRIBER_UPDATE");
  }

  const keys = Object.keys(input).sort().join(",");

  if (
    keys !==
    "endsAt,mode,registrationIntentId,revision,startsAt"
  ) {
    throw Error("INVALID_SUBSCRIBER_UPDATE_FIELDS");
  }

  return {
    registrationIntentId: input.registrationIntentId,
    revision: input.revision,
    ...normalizePolicy(input)
  };
}

async function updateSubscriber(pool, input) {

  const requested = validateUpdate(input);

  const client = await pool.connect();

  let committed = false;

  try {

    await client.query("BEGIN");

    await client.query(
      "SET LOCAL lock_timeout = '5s'"
    );

    await client.query(
      "SET LOCAL statement_timeout = '10s'"
    );

    // Same lock order as the normal owner login transaction.

    const owner = await client.query(`
      SELECT c.registration_intent_id
      ${OWNER_FROM}
      WHERE c.registration_intent_id=$1
        AND ${ELIGIBLE}
      FOR UPDATE OF c,a,p,u,b,br
    `, [requested.registrationIntentId]);

    if (owner.rowCount !== 1) {
      throw Error("SUBSCRIBER_NOT_FOUND");
    }

    const current = await client.query(`
      SELECT revision
      FROM public.paisarule_subscriber_access
      WHERE registration_intent_id=$1
      FOR UPDATE
    `, [requested.registrationIntentId]);

    if (current.rowCount > 1) {
      throw Error("SUBSCRIBER_POLICY_INVALID");
    }

    const revision = current.rowCount === 0
      ? "0"
      : String(current.rows[0].revision);

    if (requested.revision !== revision) {
      throw Error("SUBSCRIBER_REVISION_CONFLICT");
    }

    const saved = await client.query(`
      INSERT INTO public.paisarule_subscriber_access (
        registration_intent_id,
        mode,
        starts_at,
        ends_at,
        revision,
        updated_at
      )

      VALUES (
        $1,$2,$3,$4,1,clock_timestamp()
      )

      ON CONFLICT (registration_intent_id)

      DO UPDATE SET
        mode=EXCLUDED.mode,
        starts_at=EXCLUDED.starts_at,
        ends_at=EXCLUDED.ends_at,
        revision=
          paisarule_subscriber_access.revision+1,
        updated_at=clock_timestamp()

      RETURNING revision

    `, [
      requested.registrationIntentId,
      requested.mode,
      requested.startsAt,
      requested.endsAt
    ]);

    if (saved.rowCount !== 1) {
      throw Error("SUBSCRIBER_SAVE_UNCONFIRMED");
    }

    await client.query("COMMIT");

    committed = true;

    return {
      registrationIntentId:
        requested.registrationIntentId,

      mode: requested.mode,
      startsAt: requested.startsAt,
      endsAt: requested.endsAt,

      revision: String(saved.rows[0].revision)
    };

  } finally {

    if (!committed) {
      await client.query("ROLLBACK").catch(() => {});
    }

    client.release(committed ? undefined : true);
  }
}

module.exports = Object.freeze({
  readLoginAccess,
  listSubscribers,
  updateSubscriber,
  validateUpdate
});