"use strict";

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const CODE =
  /^[A-Z0-9]+$/;

function validateScope(scope) {

  if (!scope || scope.role !== "OWNER") {

    throw Error("AUTHENTICATED_OWNER_REQUIRED");

  }

  for (const key of [
    "ownerId",
    "businessId",
    "branchId"
  ]) {

    if (
      typeof scope[key] !== "string" ||
      !UUID.test(scope[key])
    ) {

      throw Error("INVALID_AUTHENTICATED_SCOPE");

    }

  }

  return Object.freeze({

    role:"OWNER",

    ownerId:scope.ownerId,

    businessId:scope.businessId,

    branchId:scope.branchId

  });

}

function validateCode(value) {

  if (
    typeof value !== "string" ||
    !CODE.test(value)
  ) {

    throw Error(
      "SYSTEM_NUMBERING_CODE_UNAVAILABLE"
    );

  }

  return value;

}

function deriveInternalCode(id) {

  if (
    typeof id !== "string" ||
    !UUID.test(id)
  ) {

    throw Error("INVALID_SYSTEM_CODE_IDENTITY");

  }

  // Candidate rule:
  // Preserve all 128 UUID bits.
  // No truncation, random code or client input.

  return id.replace(/-/g,"").toUpperCase();

}

function createNumberingProvisioning({

  pool,

  assertDatabaseIdentity

} = {}) {

  if (
    !pool ||
    typeof pool.connect !== "function" ||
    typeof assertDatabaseIdentity !== "function"
  ) {

    throw Error(
      "VERIFIED_PROVISIONING_DATABASE_REQUIRED"
    );

  }

  async function resolveProvisionedCodes(input) {

    const scope = validateScope(input);

    const client = await pool.connect();

    let begun = false;

    let discard = false;

    try {

      await client.query("BEGIN READ ONLY");

      begun = true;

      await assertDatabaseIdentity(client);

      // PAISARULE_D521_R78_PROVISIONING_RLS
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

      await client.query(
        "SET LOCAL statement_timeout = '10000'"
      );

      const result = await client.query(

        `
        SELECT

          b.business_id::text AS business_id,

          br.branch_id::text AS branch_id,

          a.registration_intent_id::text AS owner_id,

          s.business_code,

          s.branch_code,

          s.status AS series_status

        FROM public.paisarule_registration_applications a

        JOIN public.paisarule_businesses b

          ON b.business_id = a.business_id

         AND b.registration_intent_id =
             a.registration_intent_id

        JOIN public.paisarule_branches br

          ON br.branch_id = a.branch_id

         AND br.business_id = b.business_id

         AND br.registration_intent_id =
             a.registration_intent_id

        LEFT JOIN public.paisarule_customer_series s

          ON s.owner_id = a.registration_intent_id

         AND s.business_id = b.business_id

         AND s.branch_id = br.branch_id

        WHERE a.registration_intent_id = $1::uuid

          AND b.business_id = $2::uuid

          AND br.branch_id = $3::uuid

          AND a.approval_status IN (
            'APPROVED',
            'SELF_REGISTERED'
          )

          AND b.access_status = 'ACTIVE'

          AND br.access_status = 'ACTIVE'
        `,

        [

          scope.ownerId,

          scope.businessId,

          scope.branchId

        ]

      );

      if (
        !Array.isArray(result.rows) ||
        result.rows.length !== 1
      ) {

        throw Error(
          "NUMBERING_PROVISIONING_SCOPE_UNAVAILABLE"
        );

      }

      const row = result.rows[0];

      if (

        row.owner_id !== scope.ownerId ||

        row.business_id !== scope.businessId ||

        row.branch_id !== scope.branchId

      ) {

        throw Error(
          "NUMBERING_PROVISIONING_SCOPE_MISMATCH"
        );

      }

      let businessCode;

      let branchCode;

      if (row.series_status === "LOCKED") {

        // Existing permanently locked series:
        // Never replace the original codes.

        businessCode =
          validateCode(row.business_code);

        branchCode =
          validateCode(row.branch_code);

      } else if (

        row.series_status === null &&

        row.business_code === null &&

        row.branch_code === null

      ) {

        // New branch without an existing series.

        businessCode =
          deriveInternalCode(row.business_id);

        branchCode =
          deriveInternalCode(row.branch_id);

      } else {

        throw Error(
          "UNSUPPORTED_NUMBERING_PROVISIONING_STATE"
        );

      }

      const projected = Object.freeze({

        ownerId:scope.ownerId,

        businessId:scope.businessId,

        branchId:scope.branchId,

        businessCode,

        branchCode

      });

      await client.query("COMMIT");

      begun = false;

      return projected;

    } catch(error) {

      if (begun) {

        try {

          await client.query("ROLLBACK");

          begun = false;

        } catch {

          discard = true;

        }

      }

      throw error;

    } finally {

      client.release(discard);

    }

  }

  return Object.freeze({

    resolveProvisionedCodes

  });

}

module.exports = Object.freeze({

  createNumberingProvisioning,

  deriveInternalCode

});