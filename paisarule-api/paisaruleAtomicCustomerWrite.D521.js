"use strict";

const { createHash } = require("node:crypto");

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function fail(code) {
    throw new Error(code);
}

function requireOne(result, code) {
    if (result.rowCount !== 1) {
        fail(code);
    }
    return result.rows[0];
}

function validateIntent(input) {

    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).sort().join(",") !==
            "draftId,requestId,revision" ||
        !UUID.test(input.draftId) ||
        !UUID.test(input.requestId) ||
        !Number.isSafeInteger(input.revision) ||
        input.revision < 1
    ) {
        fail("INVALID_CUSTOMER_SAVE_INTENT");
    }

    return Object.freeze({
        draftId: input.draftId.toLowerCase(),
        requestId: input.requestId.toLowerCase(),
        revision: input.revision
    });
}

function createAtomicCustomerWriteRepository({
    pool,
    assertDatabaseIdentity,
    authorizeTransaction,
    buildValidatedProfile,
    formatCustomerId,
    resolveVerifiedMedia
} = {}) {

    if (
        !pool ||
        typeof pool.connect !== "function" ||
        [
            assertDatabaseIdentity,
            authorizeTransaction,
            buildValidatedProfile,
            formatCustomerId,
            resolveVerifiedMedia
        ].some(fn => typeof fn !== "function")
    ) {
        fail("CUSTOMER_WRITE_DEPENDENCIES_REQUIRED");
    }

    async function createCustomer(
        authorization,
        rawIntent
    ) {

        const intent = validateIntent(rawIntent);

        const client = await pool.connect();

        let discard = false;
        let transaction = false;

        try {

            await client.query("BEGIN");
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

            const runtime = requireOne(
                await client.query(`
                    SELECT current_user AS role,
                           rolsuper,
                           rolbypassrls,
                           pg_has_role(
                               current_user,
                               'paisarule_api_runtime',
                               'USAGE'
                           ) AS inherited
                    FROM pg_roles
                    WHERE rolname = current_user
                `),
                "CUSTOMER_RUNTIME_UNKNOWN"
            );

            if (
                runtime.role !== "paisarule_api_login" ||
                runtime.rolsuper ||
                runtime.rolbypassrls ||
                runtime.inherited !== true
            ) {
                fail("UNSAFE_CUSTOMER_WRITE_RUNTIME");
            }

            // Trusted server authority MUST validate and lock
            // active session, eligibility and write permission.

            const scope = await authorizeTransaction(
                client,
                authorization
            );

            if (
                !scope ||
                scope.role !== "OWNER" ||
                !UUID.test(scope.ownerId) ||
                !UUID.test(scope.businessId) ||
                !UUID.test(scope.branchId)
            ) {
                fail("CUSTOMER_WRITE_NOT_AUTHORIZED");
            }

            const tenant = [
                scope.ownerId,
                scope.businessId,
                scope.branchId
            ];

            await client.query(`
                SELECT
                    set_config(
                        'paisarule.owner_id',$1,true
                    ),
                    set_config(
                        'paisarule.business_id',$2,true
                    ),
                    set_config(
                        'paisarule.branch_id',$3,true
                    )
            `, tenant);

            // Serialize operations for this specific draft.

            const draft = requireOne(
                await client.query(`
                    SELECT revision,
                           edit_customer_id,
                           draft_payload,
                           expires_at,
                           expires_at > clock_timestamp()
                               AS active
                    FROM public.paisarule_customer_drafts
                    WHERE owner_id=$1
                      AND business_id=$2
                      AND branch_id=$3
                      AND draft_id=$4
                    FOR UPDATE
                `, [...tenant, intent.draftId]),
                "CUSTOMER_DRAFT_NOT_FOUND"
            );

            if (draft.edit_customer_id !== null) {
                fail("EDIT_DRAFT_CANNOT_CREATE_CUSTOMER");
            }

            // Return the original committed result after
            // a lost response. Never allocate another ID.

            const previous = await client.query(`
                SELECT request_id,
                       draft_id,
                       draft_revision,
                       operation,
                       status,
                       customer_id
                FROM public.paisarule_customer_save_requests
                WHERE owner_id=$1
                  AND business_id=$2
                  AND branch_id=$3
                  AND (
                      request_id=$4
                      OR (
                          draft_id=$5
                          AND operation='CREATE'
                      )
                  )
                FOR UPDATE
            `, [
                ...tenant,
                intent.requestId,
                intent.draftId
            ]);

            if (previous.rowCount > 0) {

                if (previous.rowCount !== 1) {
                    fail("CUSTOMER_REQUEST_CONFLICT");
                }

                const row = previous.rows[0];

                if (
                    row.draft_id !== intent.draftId ||
                    row.operation !== "CREATE" ||
                    String(row.draft_revision) !==
                        String(intent.revision)
                ) {
                    fail("CUSTOMER_REQUEST_CONFLICT");
                }

                if (
                    row.status !== "COMMITTED" ||
                    typeof row.customer_id !== "string"
                ) {
                    fail("CUSTOMER_REQUEST_RECONCILIATION_REQUIRED");
                }

                const existing = requireOne(
                    await client.query(`
                        SELECT customer_id,profile
                        FROM public.paisarule_customers
                        WHERE owner_id=$1
                          AND business_id=$2
                          AND branch_id=$3
                          AND customer_id=$4
                    `, [...tenant,row.customer_id]),
                    "COMMITTED_CUSTOMER_NOT_FOUND"
                );

                await client.query("COMMIT");
                transaction = false;

                return {
                    success:true,
                    status:"COMMITTED",
                    customerId:existing.customer_id,
                    profile:existing.profile,
                    replayed:true
                };
            }

            if (
                draft.active !== true ||
                String(draft.revision) !==
                    String(intent.revision)
            ) {
                fail("CUSTOMER_DRAFT_REVISION_CONFLICT");
            }

            // Verified media references must be resolved
            // using this transaction and this tenant.

            const media = await resolveVerifiedMedia(
                client,
                scope,
                intent.draftId,
                draft.draft_payload
            );

            // Allocate exclusively on the server.
            // The series row remains locked until COMMIT.

            const series = requireOne(
                await client.query(`
                    SELECT business_code,
                           branch_code,
                           starting_customer_number,
                           last_issued_customer_number
                    FROM public.paisarule_customer_series
                    WHERE owner_id=$1
                      AND business_id=$2
                      AND branch_id=$3
                      AND status='LOCKED'
                    FOR UPDATE
                `, tenant),
                "CUSTOMER_SERIES_NOT_CONFIGURED"
            );

            const last =
                series.last_issued_customer_number;

            const start =
                last === null
                    ? series.starting_customer_number
                    : last === 999999
                        ? 1
                        : last + 1;

            if (
                !Number.isSafeInteger(start) ||
                start < 1 ||
                start > 999999
            ) {
                fail("CUSTOMER_SERIES_INVALID");
            }

            const number = requireOne(
                await client.query(`
                    SELECT public
                        .paisarule_find_available_customer_number_D521(
                            $1::uuid,
                            $2::uuid,
                            $3::uuid,
                            $4::integer
                        ) AS available_number
                `, [...tenant,start]),
                "CUSTOMER_NUMBER_UNAVAILABLE"
            ).available_number;

            if (
                !Number.isSafeInteger(number) ||
                number < 1 ||
                number > 999999
            ) {
                fail("CUSTOMER_SERIES_EXHAUSTED");
            }

            const customerId = formatCustomerId(
                series.business_code,
                series.branch_code,
                number
            );

            if (
                typeof customerId !== "string" ||
                !customerId
            ) {
                fail("CUSTOMER_ID_FORMAT_INVALID");
            }

            // The profile builder must construct and validate
            // a complete CustomerProfile on the server.
            // Client-provided IDs or audit fields are not trusted.

            const profile = await buildValidatedProfile({
                client,
                scope,
                customerId,
                media,
                draftId: intent.draftId,
                draft: draft.draft_payload
            });

            if (
                !profile ||
                profile.identity?.customerId !== customerId ||
                profile.identity?.branchId !== scope.branchId ||
                profile.identity?.businessId !== scope.businessId
            ) {
                fail("CUSTOMER_PROFILE_SCOPE_INVALID");
            }

            const serialized = JSON.stringify(profile);

            const digest = createHash("sha256")
                .update(serialized,"utf8")
                .digest("hex");

            requireOne(
                await client.query(`
                    INSERT INTO
                        public.paisarule_customer_save_requests (
                            owner_id,
                            business_id,
                            branch_id,
                            request_id,
                            draft_id,
                            draft_revision,
                            payload_sha256,
                            operation,
                            status
                        )
                    VALUES (
                        $1,$2,$3,$4,$5,$6,$7,
                        'CREATE','PENDING'
                    )
                    RETURNING request_id
                `, [
                    ...tenant,
                    intent.requestId,
                    intent.draftId,
                    intent.revision,
                    digest
                ]),
                "CUSTOMER_REQUEST_INSERT_FAILED"
            );

            requireOne(
                await client.query(`
                    UPDATE public.paisarule_customer_series
                    SET last_issued_customer_number=$4,
                        updated_at=clock_timestamp()
                    WHERE owner_id=$1
                      AND business_id=$2
                      AND branch_id=$3
                    RETURNING last_issued_customer_number
                `, [...tenant,number]),
                "CUSTOMER_COUNTER_UPDATE_FAILED"
            );

            requireOne(
                await client.query(`
                    INSERT INTO
                        public.paisarule_customer_issued_numbers (
                            owner_id,
                            business_id,
                            branch_id,
                            customer_number
                        )
                    VALUES ($1,$2,$3,$4)
                    RETURNING customer_number
                `, [...tenant,number]),
                "CUSTOMER_NUMBER_ISSUE_FAILED"
            );

            const saved = requireOne(
                await client.query(`
                    INSERT INTO public.paisarule_customers (
                        owner_id,
                        business_id,
                        branch_id,
                        customer_id,
                        profile
                    )
                    VALUES ($1,$2,$3,$4,$5::jsonb)
                    RETURNING customer_id,profile
                `, [...tenant,customerId,serialized]),
                "CUSTOMER_INSERT_FAILED"
            );



            requireOne(
                await client.query(`
                    UPDATE
                        public.paisarule_customer_save_requests
                    SET status='COMMITTED',
                        customer_id=$5,
                        completed_at=clock_timestamp()
                    WHERE owner_id=$1
                      AND business_id=$2
                      AND branch_id=$3
                      AND request_id=$4
                      AND status='PENDING'
                    RETURNING request_id
                `, [
                    ...tenant,
                    intent.requestId,
                    customerId
                ]),
                "CUSTOMER_REQUEST_COMMIT_FAILED"
            );

            await client.query("COMMIT");
            transaction = false;

            return {
                success:true,
                status:"COMMITTED",
                customerId:saved.customer_id,
                profile:saved.profile,
                replayed:false
            };

        } catch (error) {

            if (transaction) {
                try {
                    await client.query("ROLLBACK");
                } catch {
                    discard = true;
                }
            }

            // Caller must reconcile uncertain results.
            // Never generate a fresh request automatically.

            throw error;

        } finally {

            client.release(discard);

        }
    }

    return Object.freeze({
        createCustomer
    });
}

module.exports = Object.freeze({
    validateIntent,
    createAtomicCustomerWriteRepository
});