"use strict";

const crypto = require("node:crypto");

const {
  AsyncLocalStorage
} = require("node:async_hooks");

const requestStorage = new AsyncLocalStorage();

const LOOKUP_SQL = "\nWITH db_clock AS MATERIALIZED (\n  SELECT clock_timestamp() AS server_now\n)\nSELECT\n  s.owner_id,\n  s.branch_id,\n  b.business_id,\n  p.owner_name,\n  p.business_name,\n  p.branch_area,\n  p.username,\n  s.created_at AS login_at,\n  s.revoked_at,\n  s.expires_at,\n  t.server_now AS database_now\nFROM public.paisarule_owner_sessions s\n\nJOIN public.paisarule_owner_credentials c\n  ON c.registration_intent_id=s.owner_id\n\nJOIN public.paisarule_registration_applications a\n  ON a.registration_intent_id=c.registration_intent_id\n AND a.branch_id=s.branch_id\n\nJOIN public.paisarule_registration_application_profiles p\n  ON p.registration_intent_id=c.registration_intent_id\n\nJOIN public.paisarule_owner_username_reservations u\n  ON u.registration_intent_id=c.registration_intent_id\n AND u.username=p.username\n\nJOIN public.paisarule_businesses b\n  ON b.registration_intent_id=c.registration_intent_id\n AND b.business_id=a.business_id\n\nJOIN public.paisarule_branches br\n  ON br.registration_intent_id=c.registration_intent_id\n AND br.branch_id=a.branch_id\n AND br.business_id=b.business_id\n\nCROSS JOIN db_clock t\n\nWHERE s.token_digest=$1\n  AND s.revoked_at IS NULL\n  AND s.expires_at \u003e t.server_now\n  AND a.approval_status IN (\u0027APPROVED\u0027,\u0027SELF_REGISTERED\u0027)\n  AND u.reservation_status=\u0027ACTIVE\u0027\n  AND b.access_status=\u0027ACTIVE\u0027\n  AND br.access_status=\u0027ACTIVE\u0027\n";

const ELIGIBILITY_LOCK_SQL = "\nSELECT\n  c.registration_intent_id::text AS owner_id,\n  a.branch_id::text AS branch_id\n\nFROM public.paisarule_owner_credentials c\n\nJOIN public.paisarule_registration_applications a\n  ON a.registration_intent_id=c.registration_intent_id\n\nJOIN public.paisarule_registration_application_profiles p\n  ON p.registration_intent_id=c.registration_intent_id\n\nJOIN public.paisarule_owner_username_reservations u\n  ON u.registration_intent_id=c.registration_intent_id\n AND u.username=p.username\n\nJOIN public.paisarule_businesses b\n  ON b.registration_intent_id=c.registration_intent_id\n AND b.business_id=a.business_id\n\nJOIN public.paisarule_branches br\n  ON br.registration_intent_id=c.registration_intent_id\n AND br.branch_id=a.branch_id\n AND br.business_id=b.business_id\n\nWHERE c.registration_intent_id::text=$1\n  AND a.branch_id::text=$2\n  AND a.approval_status IN (\u0027APPROVED\u0027,\u0027SELF_REGISTERED\u0027)\n  AND u.reservation_status=\u0027ACTIVE\u0027\n  AND b.access_status=\u0027ACTIVE\u0027\n  AND br.access_status=\u0027ACTIVE\u0027\n\nFOR UPDATE OF c,a,p,u,b,br\n";

const LOCK_SQL = "\nSELECT\n  owner_id,\n  branch_id\nFROM public.paisarule_owner_sessions\nWHERE token_digest = $1\n  AND owner_id = $2\n  AND branch_id = $3\n  AND revoked_at IS NULL\nFOR UPDATE\n";

function runWithCustomerRequest(req,operation) {

  return requestStorage.run(req,operation);

}

function createTransactionWriteGuard({
  authorizeWrite
} = {}) {

  if (typeof authorizeWrite !== "function") {
    throw Error("WRITE_AUTHORITY_REQUIRED");
  }

  return async function guard(client,scope) {

    const req = requestStorage.getStore();

    if (
      !req ||
      req.method !== "POST" ||
      !scope ||
      await authorizeWrite(scope,req) !== true
    ) {
      throw Error("TRANSACTION_WRITE_DENIED");
    }

    const header = req.headers?.authorization;

    const match =
      typeof header === "string"
        ? /^Bearer ([a-fA-F0-9]{64})$/.exec(header)
        : null;

    if (!match) {
      throw Error("TRANSACTION_SESSION_REQUIRED");
    }

    const digest = crypto
      .createHash("sha256")
      .update(match[1].toLowerCase(),"utf8")
      .digest("hex");

    // Preserve the existing session-renewal
    // lock acquisition order.

    const eligibility = await client.query(
      ELIGIBILITY_LOCK_SQL,
      [scope.ownerId,scope.branchId]
    );

    if (
      eligibility.rows.length !== 1 ||
      eligibility.rows[0].owner_id !== scope.ownerId ||
      eligibility.rows[0].branch_id !== scope.branchId
    ) {
      throw Error("TRANSACTION_ELIGIBILITY_DENIED");
    }

    const locked = await client.query(
      LOCK_SQL,
      [
        digest,
        scope.ownerId,
        scope.branchId
      ]
    );

    if (
      locked.rows.length !== 1 ||
      locked.rows[0].owner_id !== scope.ownerId ||
      locked.rows[0].branch_id !== scope.branchId
    ) {
      throw Error("TRANSACTION_SESSION_REVOKED");
    }

    // Fresh PostgreSQL time is evaluated after
    // the session lock has been acquired.

    const result = await client.query(
      LOOKUP_SQL,[digest]
    );

    if (result.rows.length !== 1) {
      throw Error("TRANSACTION_SESSION_EXPIRED");
    }

    const row = result.rows[0];

    if (
      row.owner_id !== scope.ownerId ||
      row.business_id !== scope.businessId ||
      row.branch_id !== scope.branchId ||
      row.revoked_at !== null ||
      !(row.expires_at instanceof Date) ||
      !(row.database_now instanceof Date) ||
      !Number.isFinite(row.expires_at.getTime()) ||
      !Number.isFinite(row.database_now.getTime()) ||
      row.expires_at.getTime() <=
        row.database_now.getTime()
    ) {
      throw Error("TRANSACTION_SESSION_INVALID");
    }

    if (await authorizeWrite(scope,req) !== true) {
      throw Error("TRANSACTION_WRITE_EXPIRED");
    }

  };

}

module.exports = Object.freeze({
  runWithCustomerRequest,
  createTransactionWriteGuard
});