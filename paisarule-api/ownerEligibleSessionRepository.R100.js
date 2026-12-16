"use strict";

// PAISARULE D521-R21
// All expiry and renewal decisions use PostgreSQL time.
// No device timestamp is accepted.
// No background activity automatically renews a session.

const LOOKUP_SQL = `
WITH db_clock AS MATERIALIZED (
  SELECT clock_timestamp() AS server_now
)
SELECT
  s.owner_id,
  s.branch_id,
  b.business_id,
  p.owner_name,
  p.business_name,
  p.branch_area,
  p.username,
  s.created_at AS login_at,
  s.revoked_at,
  s.expires_at,
  t.server_now AS database_now,
  s.session_id::text AS stream_session_id
FROM public.paisarule_owner_sessions s

JOIN public.paisarule_owner_credentials c
  ON c.registration_intent_id=s.owner_id

JOIN public.paisarule_registration_applications a
  ON a.registration_intent_id=c.registration_intent_id
 AND a.branch_id=s.branch_id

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

CROSS JOIN db_clock t

WHERE s.token_digest=$1
  AND s.revoked_at IS NULL
  AND s.expires_at > t.server_now
  AND a.approval_status IN ('APPROVED','SELF_REGISTERED')
  AND u.reservation_status='ACTIVE'
  AND b.access_status='ACTIVE'
  AND br.access_status='ACTIVE'
`;

const ELIGIBILITY_LOCK_SQL = `
SELECT
  c.registration_intent_id::text AS owner_id,
  a.branch_id::text AS branch_id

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

WHERE c.registration_intent_id::text=$1
  AND a.branch_id::text=$2
  AND a.approval_status IN ('APPROVED','SELF_REGISTERED')
  AND u.reservation_status='ACTIVE'
  AND b.access_status='ACTIVE'
  AND br.access_status='ACTIVE'

FOR UPDATE OF c,a,p,u,b,br
`;

const RENEW_SQL = `
UPDATE public.paisarule_owner_sessions
SET
  expires_at = GREATEST(
    expires_at,
    clock_timestamp() + INTERVAL '60 minutes'
  ),
  updated_at = clock_timestamp()
WHERE token_digest = $1
  AND owner_id = $2
  AND branch_id = $3
  AND revoked_at IS NULL
  AND expires_at > clock_timestamp()
RETURNING
  owner_id,
  branch_id,
  revoked_at,
  expires_at,
  clock_timestamp() AS database_now
`;

const LOCK_SQL = `
SELECT
  owner_id,
  branch_id
FROM public.paisarule_owner_sessions
WHERE token_digest = $1
  AND owner_id = $2
  AND branch_id = $3
  AND revoked_at IS NULL
FOR UPDATE
`;

function validDigest(value) {

  return (
    typeof value === "string" &&
    /^[a-f0-9]{64}$/.test(value)
  );
}

function validId(value) {

  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 256 &&
    value.trim() === value
  );
}

function toIso(value) {

  if (
    !(value instanceof Date) ||
    !Number.isFinite(value.getTime())
  ) {
    throw Error("INVALID_DATABASE_TIMESTAMP");
  }

  return value.toISOString();
}

function project(result) {

  if (
    !result ||
    !Array.isArray(result.rows)
  ) {
    throw Error("INVALID_SESSION_RESULT");
  }

  if (
    result.rowCount === 0 &&
    result.rows.length === 0
  ) {
    return null;
  }

  if (
    result.rowCount !== 1 ||
    result.rows.length !== 1
  ) {
    throw Error("AMBIGUOUS_SESSION_RESULT");
  }

  const row = result.rows[0];

  if (
    !row ||
    !validId(row.owner_id) ||
    !validId(row.branch_id) ||
    row.revoked_at !== null
  ) {
    throw Error("INVALID_SESSION_RECORD");
  }

  const databaseNow = toIso(row.database_now);
  const expiresAt = toIso(row.expires_at);

  if (
    Date.parse(expiresAt) <=
    Date.parse(databaseNow)
  ) {
    return null;
  }

  return Object.freeze({
    active:true,
    role:"OWNER",
    ownerId:row.owner_id,
    branchId:row.branch_id,
    revokedAt:null,
    databaseNow,
    expiresAt
  });
}

function createOwnerEligibleSessionRepository({
  pool,
  assertDatabaseIdentity
} = {}) {

  if (
    !pool ||
    typeof pool.connect !== "function" ||
    typeof assertDatabaseIdentity !== "function"
  ) {
    throw Error("SESSION_REPOSITORY_DEPENDENCIES_REQUIRED");
  }

  async function execute(operation,readOnly) {

    let client;
    let begun = false;
    let discard = false;

    try {

      client = await pool.connect();

      await client.query(
        readOnly ? "BEGIN READ ONLY" : "BEGIN"
      );

      begun = true;

      await assertDatabaseIdentity(client);

      await client.query(
        "SET LOCAL search_path = pg_catalog, public"
      );

      await client.query(
        "SET LOCAL lock_timeout = '5s'"
      );

      await client.query(
        "SET LOCAL statement_timeout = '10s'"
      );

      const result = await operation(client);

      await client.query(
        result === null ? "ROLLBACK" : "COMMIT"
      );

      begun = false;

      return result;

    } catch {

      discard = true;

      if (client && begun) {

        try {
          await client.query("ROLLBACK");
        } catch {}
      }

      throw Error("OWNER_SESSION_REPOSITORY_UNAVAILABLE");

    } finally {

      if (client) {
        try {
          client.release(
            discard ? true : undefined
          );
        } catch {}
      }
    }
  }

  async function lookupByTokenDigest(digest) {

    if (!validDigest(digest)) {
      return null;
    }

    return execute(async client => {

      const result = await client.query(
        LOOKUP_SQL,
        [digest]
      );

      const session = project(result);

      if (session === null) {
        return null;
      }

      const row = result.rows[0];

      if (
        typeof row.business_id !== "string" ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(row.business_id)
      ) {
        throw Error("INVALID_DATABASE_BUSINESS_ID");
      }

      const ownerName =
        typeof row.owner_name === "string"
          ? row.owner_name.trim()
          : "";

      const businessName =
        typeof row.business_name === "string"
          ? row.business_name.trim()
          : "";

      const branchName =
        typeof row.branch_area === "string"
          ? row.branch_area.trim()
          : "";

      const username =
        typeof row.username === "string"
          ? row.username
          : "";

      if (
        !branchName ||
        branchName.length > 80 ||
        /[\u0000-\u001f\u007f]/.test(branchName) ||
        !/^[a-z0-9._]{3,64}$/.test(username)
      ) {
        throw Error("INVALID_OWNER_SETTINGS_IDENTITY");
      }

      if (
        !ownerName ||
        !businessName ||
        ownerName.length > 256 ||
        businessName.length > 256 ||
        /[\u0000-\u001f\u007f]/.test(ownerName) ||
        /[\u0000-\u001f\u007f]/.test(businessName)
      ) {
        throw Error("INVALID_OWNER_DISPLAY_IDENTITY");
      }

      const loginAt = toIso(row.login_at);

      if (
        Date.parse(loginAt) >
        Date.parse(session.databaseNow)
      ) {
        throw Error("INVALID_OWNER_LOGIN_TIMESTAMP");
      }

      if (
        typeof row.stream_session_id !== "string" ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
          .test(row.stream_session_id)
      ) {
        throw Error("INVALID_STREAM_SESSION_ID");
      }

      return Object.freeze({
        ...session,
        sessionId:row.stream_session_id,
        businessId:row.business_id,
        ownerName,
        businessName,
        branchName,
        username,
        loginAt
      });

    },true);
  }

  async function renewAuthorizedActivity({
    tokenDigest,
    ownerId,
    branchId
  } = {}) {

    // This method is internal only.
    // Owner and branch identity must come from
    // an authenticated server-side session.
    // Never invoke directly from client JSON.

    if (
      !validDigest(tokenDigest) ||
      !validId(ownerId) ||
      !validId(branchId)
    ) {
      return null;
    }

    const params = [
      tokenDigest,
      ownerId,
      branchId
    ];

    return execute(async client => {

      // Acquire the session lock first, then
      // evaluate expiry using fresh DB time.

      const eligibility = await client.query(
        ELIGIBILITY_LOCK_SQL,
        [ownerId,branchId]
      );

      if (
        !eligibility ||
        !Array.isArray(eligibility.rows)
      ) {
        throw Error("INVALID_ELIGIBILITY_RESULT");
      }

      if (
        eligibility.rowCount===0 &&
        eligibility.rows.length===0
      ) {
        return null;
      }

      if (
        eligibility.rowCount!==1 ||
        eligibility.rows.length!==1 ||
        eligibility.rows[0].owner_id!==ownerId ||
        eligibility.rows[0].branch_id!==branchId
      ) {
        throw Error("ELIGIBILITY_IDENTITY_MISMATCH");
      }

      const locked = await client.query(
        LOCK_SQL,
        params
      );

      if (
        !locked ||
        !Array.isArray(locked.rows)
      ) {
        throw Error("INVALID_SESSION_LOCK_RESULT");
      }

      if (
        locked.rowCount === 0 &&
        locked.rows.length === 0
      ) {
        return null;
      }

      if (
        locked.rowCount !== 1 ||
        locked.rows.length !== 1 ||
        locked.rows[0].owner_id !== ownerId ||
        locked.rows[0].branch_id !== branchId
      ) {
        throw Error("SESSION_LOCK_IDENTITY_MISMATCH");
      }

      const result = await client.query(
        RENEW_SQL,
        params
      );

      const session = project(result);

      if (
        session &&
        (
          session.ownerId !== ownerId ||
          session.branchId !== branchId
        )
      ) {
        throw Error("RENEWED_SESSION_IDENTITY_MISMATCH");
      }

      return session;

    },false);
  }

  return Object.freeze({
    lookupByTokenDigest,
    renewAuthorizedActivity
  });
}

module.exports = Object.freeze({
  createOwnerEligibleSessionRepository
});