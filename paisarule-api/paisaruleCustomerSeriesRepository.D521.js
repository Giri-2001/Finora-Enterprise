"use strict";

// PAISARULE D521
// Cloud Customer Series repository.
//
// Scope and numbering codes MUST be supplied by
// trusted server-side authentication/provisioning.
//
// Never pass client-provided scope or codes here.
//
// No standalone number reservation.
// Counter advancement belongs to Customer Save
// within the same database transaction.

const MIN = 1;
const MAX = 999999;
const START_MAX = 991000;

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function validateScope(scope) {

  if (
    !scope ||
    scope.role !== "OWNER" ||
    !UUID.test(String(scope.ownerId ?? "")) ||
    !UUID.test(String(scope.businessId ?? "")) ||
    !UUID.test(String(scope.branchId ?? ""))
  ) {
    throw Error("AUTHORIZED_NUMBERING_SCOPE_REQUIRED");
  }

  return [
    scope.ownerId,
    scope.businessId,
    scope.branchId
  ];
}

function validateCode(value) {

  if (
    typeof value !== "string" ||
    !/^[A-Z0-9]+$/.test(value)
  ) {
    throw Error("SYSTEM_NUMBERING_CODE_UNAVAILABLE");
  }

  return value;
}

function validateStartingNumber(value) {

  if (
    !Number.isSafeInteger(value) ||
    value < MIN ||
    value > START_MAX
  ) {
    throw Error("INVALID_STARTING_CUSTOMER_NUMBER");
  }

  return value;
}

const SCOPE_SQL = `
SELECT br.branch_id
FROM public.paisarule_branches br
JOIN public.paisarule_businesses b
  ON b.business_id = br.business_id
 AND b.registration_intent_id =
     br.registration_intent_id
WHERE br.registration_intent_id = $1
  AND br.business_id = $2
  AND br.branch_id = $3
  AND br.access_status = 'ACTIVE'
  AND b.access_status = 'ACTIVE'
`;

const READ_SQL = `
SELECT
  owner_id,
  business_id,
  branch_id,
  business_code,
  branch_code,
  starting_customer_number,
  last_issued_customer_number,
  status,
  locked_at,
  created_at,
  updated_at
FROM public.paisarule_customer_series
WHERE owner_id = $1
  AND business_id = $2
  AND branch_id = $3
`;

const CUSTOMER_EXISTS_SQL = `
SELECT 1
FROM public.paisarule_customers
WHERE owner_id = $1
  AND business_id = $2
  AND branch_id = $3
LIMIT 1
`;

const INSERT_SQL = `
INSERT INTO public.paisarule_customer_series (
  owner_id,
  business_id,
  branch_id,
  business_code,
  branch_code,
  starting_customer_number
)
VALUES ($1,$2,$3,$4,$5,$6)
RETURNING
  owner_id,
  business_id,
  branch_id,
  business_code,
  branch_code,
  starting_customer_number,
  last_issued_customer_number,
  status,
  locked_at,
  created_at,
  updated_at
`;

function project(row, scope) {

  if (!row) {
    return null;
  }

  if (
    row.owner_id !== scope.ownerId ||
    row.business_id !== scope.businessId ||
    row.branch_id !== scope.branchId ||
    row.status !== "LOCKED"
  ) {
    throw Error("NUMBERING_SCOPE_MISMATCH");
  }

  const starting =
    validateStartingNumber(
      row.starting_customer_number
    );

  const last =
    row.last_issued_customer_number;

  if (
    last !== null &&
    (
      !Number.isSafeInteger(last) ||
      last < MIN ||
      last > MAX
    )
  ) {
    throw Error("INVALID_STORED_CUSTOMER_COUNTER");
  }

  const next =
    last === null ? starting : (last === MAX ? MIN : last + 1);

  return {
    ownerId: row.owner_id,
    businessId: row.business_id,
    branchId: row.branch_id,
    businessCode: validateCode(row.business_code),
    branchCode: validateCode(row.branch_code),
    startingCustomerNumber: starting,
    lastIssuedCustomerNumber: last,
    status: "LOCKED",
    lockedAt: new Date(row.locked_at).toISOString(),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    nextCustomerNumber: next <= MAX ? next : null,
    exhausted: next > MAX
  };
}

async function projectAvailable(
  client,row,scope
) {

  const configuration = project(row,scope);

  if (configuration === null) {
    return null;
  }

  const result = await client.query(
    `SELECT
       public.paisarule_find_available_customer_number_D521(
         $1::uuid,
         $2::uuid,
         $3::uuid,
         $4::integer
       ) AS available_number`,
    [
      scope.ownerId,
      scope.businessId,
      scope.branchId,
      configuration.nextCustomerNumber
    ]
  );

  if (
    result.rows.length !== 1 ||
    !Object.prototype.hasOwnProperty.call(
      result.rows[0],"available_number"
    )
  ) {
    throw Error("NUMBER_PREVIEW_UNAVAILABLE");
  }

  const available =
    result.rows[0].available_number;

  if (
    available !== null &&
    (
      !Number.isSafeInteger(available) ||
      available < MIN ||
      available > MAX
    )
  ) {
    throw Error("INVALID_AVAILABLE_CUSTOMER_NUMBER");
  }

  return {
    ...configuration,
    nextCustomerNumber: available,
    exhausted: available === null
  };
}

function createCustomerSeriesRepository({
  pool,
  assertDatabaseIdentity, transactionWriteGuard
}) {

  if (
    !pool ||
    typeof pool.connect !== "function" ||
    typeof assertDatabaseIdentity !== "function"
  ) {
    throw Error("VERIFIED_DATABASE_BINDING_REQUIRED");
  }

  async function transaction(readOnly,callback,writeScope) {

    let client = await pool.connect();

    let begun = false;

    try {

      await client.query(
        readOnly
          ? "BEGIN READ ONLY"
          : "BEGIN"
      );

      begun = true;

      await assertDatabaseIdentity(client);

      await client.query(
        "SET LOCAL statement_timeout = '15000'"
      );

      await client.query(
        "SET LOCAL lock_timeout = '5000'"
      );

      if (!readOnly && transactionWriteGuard) {
        await transactionWriteGuard(client,writeScope);
      }

      const result = await callback(client);

      if (!readOnly && transactionWriteGuard) {
        await transactionWriteGuard(client,writeScope);
      }

      await client.query("COMMIT");

      begun = false;

      return result;

    } catch (error) {

      if (begun) {

        try {
          await client.query("ROLLBACK");
        } catch {
          client.release(true);
          begun = false;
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

  async function verifyActiveScope(
    client,
    parameters,
    lock
  ) {

    const result = await client.query(
      SCOPE_SQL + (
        lock ? " FOR UPDATE OF br,b" : ""
      ),
      parameters
    );

    if (result.rows.length !== 1) {
      throw Error("ACTIVE_NUMBERING_SCOPE_REQUIRED");
    }
  }

  async function read(scope) {

    const parameters = validateScope(scope);

    return transaction(true,async client=>{

      // PAISARULE_D521_R73_F1_VERIFIED_RLS
      await client.query(
        `SELECT
          set_config('paisarule.owner_id', $1, true),
          set_config('paisarule.business_id', $2, true),
          set_config('paisarule.branch_id', $3, true)`,
        [
          scope.ownerId,
          scope.businessId,
          scope.branchId
        ]
      );



      await verifyActiveScope(
        client,parameters,false
      );

      const stored = await client.query(
        READ_SQL,parameters
      );

      if (stored.rows.length > 1) {
        throw Error("DUPLICATE_STORED_SERIES");
      }

      return await projectAvailable(
        client,stored.rows[0],scope
      );
    });
  }

  async function setup(scope,startingNumber) {

    const parameters = validateScope(scope);

    const start =
      validateStartingNumber(startingNumber);

    const businessCode =
      validateCode(scope.businessCode);

    const branchCode =
      validateCode(scope.branchCode);

    return transaction(false,async client=>{

      // PAISARULE_D521_R73_F1_VERIFIED_RLS
      await client.query(
        `SELECT
          set_config('paisarule.owner_id', $1, true),
          set_config('paisarule.business_id', $2, true),
          set_config('paisarule.branch_id', $3, true)`,
        [
          scope.ownerId,
          scope.businessId,
          scope.branchId
        ]
      );



      // Serialize setup for the same branch.

      await verifyActiveScope(
        client,parameters,true
      );

      const stored = await client.query(
        READ_SQL,parameters
      );

      if (stored.rows.length > 1) {
        throw Error("DUPLICATE_STORED_SERIES");
      }

      if (stored.rows.length === 1) {

        const current = await projectAvailable(
          client,stored.rows[0],scope
        );

        // Safe retry after successful setup.
        // Never replace an existing series.

        if (
          current.startingCustomerNumber === start &&
          current.businessCode === businessCode &&
          current.branchCode === branchCode
        ) {
          return current;
        }

        throw Error("CUSTOMER_SERIES_ALREADY_LOCKED");
      }

      // Do not assign a new starting series to a
      // branch with existing customers without
      // historical numbering reconciliation.

      const customers = await client.query(
        CUSTOMER_EXISTS_SQL,parameters
      );

      if (customers.rows.length !== 0) {
        throw Error(
          "EXISTING_CUSTOMERS_REQUIRE_RECONCILIATION"
        );
      }

      const saved = await client.query(
        INSERT_SQL,
        [
          ...parameters,
          businessCode,
          branchCode,
          start
        ]
      );

      if (saved.rows.length !== 1) {
        throw Error("CUSTOMER_SERIES_SAVE_FAILED");
      }

      return await projectAvailable(client,saved.rows[0],scope);
    },scope);
  }

  // Intentionally no reserve/advance/update method.

  return Object.freeze({
    read,
    setup
  });
}

module.exports = {
  createCustomerSeriesRepository
};