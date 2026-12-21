"use strict";

// PAISARULE D521 TASK6 R9 A
// Cloud Customer read repository.
// Existing CustomerProfile is preserved.
// No wallet, fees or payment dependencies.
// No Customer write operations.

const { createHash } = require("node:crypto");

const SESSION_LOOKUP_SQL = `
WITH db_clock AS MATERIALIZED (
  SELECT clock_timestamp() AS server_now
)
SELECT
  s.owner_id,
  s.branch_id,
  b.business_id,
  p.owner_name,
  p.business_name,
  s.created_at AS login_at,
  s.revoked_at,
  s.expires_at,
  t.server_now AS database_now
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
  AND a.approval_status='APPROVED'
  AND u.reservation_status='ACTIVE'
  AND b.access_status='ACTIVE'
  AND br.access_status='ACTIVE'
`;

function validUuid(value) {

    return typeof value === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
}

function failure(code, statusCode) {

    const error = new Error(code);

    error.code = code;
    error.statusCode = statusCode;

    return error;
}

function parseToken(authorization) {

    if (typeof authorization !== "string") {
        throw failure("SESSION_REQUIRED", 401);
    }

    const match =
        /^Bearer ([a-f0-9]{64})$/i.exec(authorization);

    if (!match) {
        throw failure("SESSION_REQUIRED", 401);
    }

    return createHash("sha256")
        .update(match[1].toLowerCase(), "utf8")
        .digest("hex");
}

function normalizeQuery(input = {}) {

    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input)
    ) {
        throw failure("INVALID_CUSTOMER_QUERY", 400);
    }

    const allowed = new Set([
        "id",
        "limit",
        "offset"
    ]);

    if (
        Object.keys(input).some(
            key => !allowed.has(key)
        )
    ) {
        throw failure("INVALID_CUSTOMER_QUERY", 400);
    }

    const id = input.id;

    if (
        id !== undefined &&
        (
            typeof id !== "string" ||
            id.length < 1 ||
            id.length > 256 ||
            id.trim() !== id ||
            /[\u0000-\u001f\u007f]/.test(id)
        )
    ) {
        throw failure("INVALID_CUSTOMER_ID", 400);
    }

    const limit = input.limit ?? 100;
    const offset = input.offset ?? 0;

    if (
        !Number.isSafeInteger(limit) ||
        limit < 1 ||
        limit > 1000 ||
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        offset > 1000000
    ) {
        throw failure("INVALID_CUSTOMER_PAGINATION", 400);
    }

    return { id, limit, offset };
}

async function readActiveCustomerCount(client, params) {
    await client.query("SAVEPOINT task3_active_customer_count");

    try {
        const result = await client.query(`
            SELECT COUNT(DISTINCT l.customer_id)::text
                AS active_customer_count

            FROM public.paisarule_loans l

            INNER JOIN public.paisarule_customers c
                ON c.owner_id = l.owner_id
               AND c.business_id = l.business_id
               AND c.branch_id = l.branch_id
               AND c.customer_id = l.customer_id

            WHERE l.owner_id = $1::uuid
              AND l.business_id = $2::uuid
              AND l.branch_id = $3::uuid

              AND UPPER(
                  BTRIM(
                      COALESCE(
                          l.loan_payload->>'status',
                          ''
                      )
                  )
              ) IN ('ACTIVE','RUNNING')

              AND EXISTS (
                  SELECT 1
                  FROM public.paisarule_owner_sessions s

                  WHERE s.token_digest = $4
                    AND s.owner_id = $1::uuid
                    AND s.branch_id = $3::uuid
                    AND s.revoked_at IS NULL
                    AND s.expires_at > clock_timestamp()
              )

            HAVING EXISTS (
                SELECT 1
                FROM public.paisarule_owner_sessions s

                WHERE s.token_digest = $4
                  AND s.owner_id = $1::uuid
                  AND s.branch_id = $3::uuid
                  AND s.revoked_at IS NULL
                  AND s.expires_at > clock_timestamp()
            )
        `, params);

        const raw =
            result.rows.length === 1
                ? result.rows[0].active_customer_count
                : null;

        const count =
            typeof raw === "string" &&
            /^(0|[1-9][0-9]*)$/.test(raw)
                ? Number(raw)
                : NaN;

        await client.query(
            "RELEASE SAVEPOINT task3_active_customer_count"
        );

        return Number.isSafeInteger(count) && count >= 0
            ? count
            : null;

    } catch (error) {
        await client.query(
            "ROLLBACK TO SAVEPOINT task3_active_customer_count"
        );

        await client.query(
            "RELEASE SAVEPOINT task3_active_customer_count"
        );

        return null;
    }
}
function createPaisaruleCloudCustomerReadRepository({

    pool,

    assertDatabaseIdentity

} = {}) {

    if (
        !pool ||
        typeof pool.connect !== "function" ||
        typeof assertDatabaseIdentity !== "function"
    ) {
        throw Error("CUSTOMER_READ_DEPENDENCIES_REQUIRED");
    }

    async function getAll(
        authorization,
        input
    ) {

        const digest = parseToken(authorization);

        const query = normalizeQuery(input);

        let client;

        let transaction = false;

        let discard = false;

        try {

            client = await pool.connect();

            await client.query("BEGIN READ ONLY");

            transaction = true;

            await assertDatabaseIdentity(client);

            await client.query(
                "SET LOCAL search_path = pg_catalog, public"
            );

            await client.query(
                "SET LOCAL statement_timeout = '8s'"
            );

            await client.query(
                "SET LOCAL lock_timeout = '3s'"
            );

            // Use inherited runtime permissions.

            const authority = await client.query(`
                SELECT
                    current_user AS role,
                    r.rolsuper,
                    r.rolbypassrls,
                    pg_has_role(
                        current_user,
                        'paisarule_api_runtime',
                        'USAGE'
                    ) AS runtime_inherited
                FROM pg_roles r
                WHERE r.rolname = current_user
            `);

            const role = authority.rows[0];

            if (
                authority.rowCount !== 1 ||
                role.role !== "paisarule_api_login" ||
                role.rolsuper ||
                role.rolbypassrls ||
                role.runtime_inherited !== true
            ) {
                throw Error("UNSAFE_CUSTOMER_RUNTIME");
            }

            const verified = await client.query(
                SESSION_LOOKUP_SQL,
                [digest]
            );

            if (verified.rowCount !== 1) {

                throw failure("SESSION_INVALID", 401);
            }

            const session = verified.rows[0];

            const ownerId = session.owner_id;

            const businessId = session.business_id;

            const branchId = session.branch_id;

            if (
                !validUuid(ownerId) ||
                !validUuid(businessId) ||
                !validUuid(branchId) ||
                session.revoked_at !== null ||
                !(session.database_now instanceof Date) ||
                !(session.expires_at instanceof Date) ||
                !Number.isFinite(
                    session.database_now.getTime()
                ) ||
                !Number.isFinite(
                    session.expires_at.getTime()
                ) ||
                session.expires_at.getTime() <=
                    session.database_now.getTime()
            ) {
                throw failure("SESSION_INVALID", 401);
            }

            // Scope is derived exclusively from the
            // authenticated server-side session.

            await client.query(`
                SELECT
                    set_config(
                        'paisarule.owner_id',
                        $1,
                        true
                    ),
                    set_config(
                        'paisarule.business_id',
                        $2,
                        true
                    ),
                    set_config(
                        'paisarule.branch_id',
                        $3,
                        true
                    )
            `, [ownerId, businessId, branchId]);

            const rows = await client.query(`
                SELECT
                    customer_id,
                    profile,
                    revision
                FROM public.paisarule_customers
                WHERE owner_id = $1::uuid
                  AND business_id = $2::uuid
                  AND branch_id = $3::uuid
                  AND (
                    $4::text IS NULL
                    OR customer_id = $4::text
                  )
                  AND EXISTS (
                    SELECT 1
                    FROM public.paisarule_owner_sessions s
                    WHERE s.token_digest = $7
                      AND s.owner_id = $1::uuid
                      AND s.branch_id = $3::uuid
                      AND s.revoked_at IS NULL
                      AND s.expires_at > clock_timestamp()
                  )
                ORDER BY customer_id
                LIMIT $5 OFFSET $6
            `, [
                ownerId,
                businessId,
                branchId,
                query.id ?? null,
                query.limit,
                query.offset,
                digest
            ]);

            // Verify session eligibility again before
            // returning authenticated business records.

            const finalSession = await client.query(
                SESSION_LOOKUP_SQL,
                [digest]
            );

            if (
                finalSession.rowCount !== 1 ||
                finalSession.rows[0].owner_id !== ownerId ||
                finalSession.rows[0].business_id !== businessId ||
                finalSession.rows[0].branch_id !== branchId
            ) {
                throw failure("SESSION_INVALID", 401);
            }

            const data = rows.rows.map(row => {

                if (
                    !row.profile ||
                    typeof row.profile !== "object" ||
                    Array.isArray(row.profile) ||
                    row.profile.identity?.customerId !==
                        row.customer_id
                ) {
                    throw Error("INVALID_CUSTOMER_PROFILE");
                }

                const customerRevision =
                    Number(row.revision);

                if (
                    (
                        typeof row.revision !== "number" &&
                        typeof row.revision !== "string"
                    ) ||
                    !/^[1-9][0-9]*$/.test(
                        String(row.revision)
                    ) ||
                    !Number.isSafeInteger(customerRevision) ||
                    customerRevision < 1
                ) {
                    throw Error("INVALID_CUSTOMER_REVISION");
                }

                return {
                    ...row.profile,
                    id: row.customer_id,
                    entity: "CUSTOMER",
                    customerRevision
                };
            });

            const activeCustomerCount =
                await readActiveCustomerCount(client, [
                    ownerId,
                    businessId,
                    branchId,
                    digest
                ]);

            await client.query("COMMIT");

            transaction = false;

            return {
                success: true,
                data,
                activeCustomerCount
            };

        } catch (error) {

            discard = true;

            if (client && transaction) {

                try {
                    await client.query("ROLLBACK");
                } catch (_) {}
            }

            if (
                error?.statusCode === 401 ||
                error?.statusCode === 400
            ) {
                throw error;
            }

            throw failure(
                "CUSTOMER_STORAGE_UNAVAILABLE",
                503
            );

        } finally {

            if (client) {

                client.release(
                    discard ? true : undefined
                );
            }
        }
    }

    return Object.freeze({
        getAll
    });
}

module.exports = Object.freeze({
    createPaisaruleCloudCustomerReadRepository
});