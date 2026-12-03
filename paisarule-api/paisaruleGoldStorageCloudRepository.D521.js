"use strict";

const {
  validateCloudGoldSettings
} = require("./paisaruleGoldStorageValidation.D521.js");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ACTIVE_SCOPE_SQL = `
SELECT
  a.registration_intent_id::text AS owner_id,
  b.business_id::text AS business_id,
  br.branch_id::text AS branch_id
FROM public.paisarule_registration_applications a
JOIN public.paisarule_businesses b
  ON b.registration_intent_id =
     a.registration_intent_id
 AND b.business_id = a.business_id
JOIN public.paisarule_branches br
  ON br.registration_intent_id =
     a.registration_intent_id
 AND br.branch_id = a.branch_id
 AND br.business_id = b.business_id
WHERE a.registration_intent_id = $1
  AND b.business_id = $2
  AND br.branch_id = $3
  AND a.approval_status IN (
    'APPROVED','SELF_REGISTERED'
  )
  AND b.access_status = 'ACTIVE'
  AND br.access_status = 'ACTIVE'
`;

const SCOPE_SQL = `
SELECT
  set_config('paisarule.owner_id',$1,true),
  set_config('paisarule.business_id',$2,true),
  set_config('paisarule.branch_id',$3,true)
`;

const READ_SQL = `
SELECT
  settings,
  revision::text AS revision
FROM public.paisarule_gold_storage_settings
WHERE owner_id = $1
  AND business_id = $2
  AND branch_id = $3
`;

const CUSTODY_SQL = `
SELECT allocation
FROM public.paisarule_gold_custody_allocations
WHERE owner_id = $1
  AND business_id = $2
  AND branch_id = $3
ORDER BY allocation_id
`;

const INSERT_SQL = `
INSERT INTO public.paisarule_gold_storage_settings (
  owner_id,
  business_id,
  branch_id,
  settings
)
VALUES ($1,$2,$3,$4::jsonb)
RETURNING settings,revision::text AS revision
`;

const UPDATE_SQL = `
UPDATE public.paisarule_gold_storage_settings
SET
  settings = $4::jsonb,
  revision = revision + 1,
  updated_at = clock_timestamp()
WHERE owner_id = $1
  AND business_id = $2
  AND branch_id = $3
  AND revision = $5::bigint
RETURNING settings,revision::text AS revision
`;

function fail(code,message) {

  const error = new Error(message || code);

  error.code = code;

  throw error;
}

function validateScope(scope) {

  if (!scope || typeof scope !== "object") {
    fail("VERIFIED_GOLD_SCOPE_REQUIRED");
  }

  const keys = [
    "ownerId","businessId","branchId"
  ];

  return keys.map(key=>{

    const value = scope[key];

    if (
      typeof value !== "string" ||
      !UUID.test(value)
    ) {
      fail("INVALID_GOLD_SCOPE");
    }

    return value.toLowerCase();
  });
}

function validateRevision(value) {

  if (value === null) {
    return null;
  }

  if (
    typeof value !== "string" ||
    !/^[1-9][0-9]{0,18}$/.test(value) ||
    BigInt(value) > 9223372036854775807n
  ) {
    fail("INVALID_GOLD_REVISION");
  }

  return value;
}

function project(row) {

  if (!row) {
    return {
      settings:null,
      revision:null
    };
  }

  if (
    !row.settings ||
    typeof row.settings !== "object" ||
    Array.isArray(row.settings)
  ) {
    fail("INVALID_STORED_GOLD_SETTINGS");
  }

  return {
    settings:row.settings,
    revision:validateRevision(row.revision)
  };
}

function createGoldStorageCloudRepository({
  pool,
  assertDatabaseIdentity,
  transactionWriteGuard
} = {}) {

  if (
    !pool ||
    typeof pool.connect !== "function" ||
    typeof assertDatabaseIdentity !== "function" ||
    typeof transactionWriteGuard !== "function"
  ) {
    fail("VERIFIED_GOLD_DATABASE_BINDING_REQUIRED");
  }

  async function transaction(
    scope,
    writing,
    operation
  ) {

    const parameters = validateScope(scope);

    let client = await pool.connect();

    let begun = false;

    try {

      await client.query(
        writing ? "BEGIN" : "BEGIN READ ONLY"
      );

      begun = true;

      await assertDatabaseIdentity(client);

      await client.query(
        "SET LOCAL statement_timeout = '20000'"
      );

      await client.query(
        "SET LOCAL lock_timeout = '5000'"
      );

      await client.query(
        SCOPE_SQL,parameters
      );

      /*
       * Existing session guard must acquire its
       * established eligibility and session locks
       * before additional branch locks.
       */

      if (writing) {
        await transactionWriteGuard(
          client,scope
        );
      }

      const active = await client.query(
        ACTIVE_SCOPE_SQL +
        (writing ? " FOR UPDATE OF br,b" : ""),
        parameters
      );

      if (active.rows.length !== 1) {
        fail("ACTIVE_GOLD_SCOPE_REQUIRED");
      }

      const row = active.rows[0];

      if (
        row.owner_id !== parameters[0] ||
        row.business_id !== parameters[1] ||
        row.branch_id !== parameters[2]
      ) {
        fail("GOLD_SCOPE_MISMATCH");
      }

      const result = await operation(
        client,parameters
      );

      if (writing) {
        await transactionWriteGuard(
          client,scope
        );
      }

      await client.query("COMMIT");

      begun = false;

      return result;

    } catch(error) {

      if (begun) {

        try {

          await client.query("ROLLBACK");

        } catch {

          client.release(true);

          client = null;
        }
      }

      throw error;

    } finally {

      if (client) {
        client.release();
      }
    }
  }

  async function read(scope) {

    return transaction(
      scope,
      false,
      async(client,parameters)=>{

        const result = await client.query(
          READ_SQL,parameters
        );

        if (result.rows.length > 1) {
          fail("DUPLICATE_GOLD_CONFIGURATION");
        }

        return project(result.rows[0]);
      }
    );
  }

  async function readCustody(scope) {

    return transaction(
      scope,
      false,
      async(client,parameters)=>{

        const result = await client.query(
          CUSTODY_SQL,parameters
        );

        return result.rows.map(
          row=>row.allocation
        );
      }
    );
  }

  async function save(
    scope,
    settings,
    expectedRevision,
    verifiedUpdatedBy
  ) {

    const revision =
      validateRevision(expectedRevision);

    if (
      !settings ||
      typeof settings !== "object" ||
      Array.isArray(settings)
    ) {
      fail("INVALID_GOLD_CONFIGURATION");
    }

    if (
      typeof verifiedUpdatedBy !== "string" ||
      !verifiedUpdatedBy.trim()
    ) {
      fail("VERIFIED_GOLD_ACTOR_REQUIRED");
    }

    /*
     * Only domain configuration enters storage.
     * No client-supplied Owner / Business / Branch
     * identity or server revision is accepted.
     */

    const allowed = new Set([
      "rooms",
      "lockers",
      "racks",
      "updatedAt",
      "updatedBy"
    ]);

    for (const key of Object.keys(settings)) {

      if (!allowed.has(key)) {
        fail("INVALID_GOLD_SETTINGS_FIELD");
      }
    }

    const prepared = structuredClone({
      rooms:settings.rooms,
      lockers:settings.lockers,
      racks:settings.racks,
      updatedAt:new Date().toISOString(),
      updatedBy:verifiedUpdatedBy.trim()
    });

    return transaction(
      scope,
      true,
      async(client,parameters)=>{

        const stored = await client.query(
          READ_SQL+" FOR UPDATE",
          parameters
        );

        if (stored.rows.length > 1) {
          fail("DUPLICATE_GOLD_CONFIGURATION");
        }

        const current = project(
          stored.rows[0]
        );

        if (current.revision !== revision) {
          fail("GOLD_REVISION_CONFLICT");
        }

        /*
         * Authoritative custody read inside the
         * same transaction as configuration save.
         * Database read errors must never become [].
         */

        const custody = await client.query(
          CUSTODY_SQL,parameters
        );

        const allocations = custody.rows.map(
          row=>row.allocation
        );

        const validation =
          validateCloudGoldSettings(
            prepared,
            allocations
          );

        if (!validation.valid) {

          fail(
            "GOLD_VALIDATION_FAILED",
            validation.errors[0]?.message
          );
        }

        const payload = JSON.stringify(
          prepared
        );

        const saved =
          revision === null
            ? await client.query(
                INSERT_SQL,
                [...parameters,payload]
              )
            : await client.query(
                UPDATE_SQL,
                [
                  ...parameters,
                  payload,
                  revision
                ]
              );

        if (saved.rows.length !== 1) {
          fail("GOLD_SAVE_NOT_CONFIRMED");
        }

        return project(saved.rows[0]);
      }
    );
  }

  /*
   * No whole-configuration DELETE.
   * Original Room / Locker / Rack removal is
   * persisted by validated configuration updates.
   *
   * No custody allocation, release or relocation
   * writes are enabled in this release foundation.
   */

  return Object.freeze({
    read,
    readCustody,
    save
  });
}

module.exports = Object.freeze({
  createGoldStorageCloudRepository
});