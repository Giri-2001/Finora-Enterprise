"use strict";

// PAISARULE D521 - AUTHENTICATED DOCUMENT TRANSACTIONS.
//
// Internal server module.
// Invoke only after trusted gateway admission.
//
// SAVE is an internal eligibility-policy mapping.
// This module does not execute a Loan Draft SAVE.
//
// Storage network operations must happen outside
// this PostgreSQL transaction.
//
// No HTTP routes or production release activation.

const {
    createLoanSessionAuthority
} = require(
    "./paisaruleLoanSessionAuthority.D521.js"
);

const {
    createLoanDocumentRepository
} = require(
    "./paisaruleLoanDocumentRepository.D521.js"
);

const {
    resolveLoanCustomer
} = require(
    "./paisaruleLoanCustomerAdapter.D521.cjs"
);

const {
    validateMetadata
} = require(
    "./paisaruleLoanDocumentIntegrity.D521.js"
);

const OPERATIONS = new Set([

    "RESERVE_AND_CLAIM",

    "MARK_RECONCILIATION",

    "CONFIRM_STORED_ORIGINAL"
]);

function fail(code) {

    const error = new Error(code);

    error.code = code;

    throw error;
}

function sameScope(a, b) {

    return Boolean(

        a && b &&

        a.ownerId === b.ownerId &&

        a.businessId === b.businessId &&

        a.branchId === b.branchId
    );
}

function exactFields(value, expected) {

    if (

        !value ||

        typeof value !== "object" ||

        Array.isArray(value) ||

        Object.keys(value).length !==
            expected.length ||

        Object.keys(value).some(
            key => !expected.includes(key)
        )

    ) {

        fail("INVALID_DOCUMENT_TRANSACTION_FIELDS");
    }
}

function createLoanDocumentAuthenticatedTransaction({

    pool,

    assertDatabaseIdentity,

    authorizeOperation,

    authorizeDocumentWrite,

    isReleased,

    policy

} = {}) {

    if (

        typeof pool?.connect !== "function" ||

        typeof assertDatabaseIdentity !== "function" ||

        typeof authorizeOperation !== "function" ||

        typeof authorizeDocumentWrite !== "function" ||

        typeof isReleased !== "function"

    ) {

        fail(
            "DOCUMENT_AUTH_TRANSACTION_DEPENDENCIES_REQUIRED"
        );
    }

    if (

        !policy ||

        !Number.isSafeInteger(policy.maxFileBytes) ||

        policy.maxFileBytes < 1

    ) {

        fail("DOCUMENT_SIZE_POLICY_REQUIRED");
    }

    const sizePolicy = Object.freeze({

        maxFileBytes: policy.maxFileBytes
    });

    async function ensureReleased() {

        if (await isReleased() !== true) {

            fail("DOCUMENT_CLOUD_NOT_RELEASED");
        }
    }

    function snapshotInput(operation, input) {

        if (operation === "RESERVE_AND_CLAIM") {

            return validateMetadata(

                input,

                sizePolicy
            );
        }

        const fields = operation ===
            "MARK_RECONCILIATION"

            ? [
                "metadata",
                "expectedRevision"
            ]

            : [
                "metadata",
                "expectedRevision",
                "storedBytes",
                "trustedStorageKey"
            ];

        exactFields(input, fields);

        const metadata = validateMetadata(

            input.metadata,

            sizePolicy
        );

        if (

            !Number.isSafeInteger(
                input.expectedRevision
            ) ||

            input.expectedRevision < 0

        ) {

            fail("UPLOAD_REVISION_CONFLICT");
        }

        const result = {

            metadata,

            expectedRevision:
                input.expectedRevision
        };

        if (
            operation ===
            "CONFIRM_STORED_ORIGINAL"
        ) {

            if (

                !Buffer.isBuffer(input.storedBytes) ||

                input.storedBytes.length !==
                    metadata.size ||

                typeof input.trustedStorageKey
                    !== "string" ||

                !input.trustedStorageKey

            ) {

                fail(
                    "ORIGINAL_DOCUMENT_BYTES_REQUIRED"
                );
            }

            // Snapshot before any asynchronous
            // database or policy operation.

            result.storedBytes = Buffer.from(
                input.storedBytes
            );

            result.trustedStorageKey =
                input.trustedStorageKey;
        }

        return Object.freeze(result);
    }

    async function execute({

        authorization,

        operation,

        input,

        expectedScope

    } = {}) {

        if (!OPERATIONS.has(operation)) {

            fail("INVALID_DOCUMENT_AUTH_OPERATION");
        }

        if (

            typeof authorization !== "string" ||

            !/^Bearer [a-f0-9]{64}$/.test(
                authorization
            )

        ) {

            fail("LOAN_SESSION_REQUIRED");
        }

        const immutableInput = snapshotInput(

            operation,

            input
        );

        const requiredScope =
            expectedScope === undefined

                ? undefined

                : Object.freeze({

                    ownerId:
                        expectedScope?.ownerId,

                    businessId:
                        expectedScope?.businessId,

                    branchId:
                        expectedScope?.branchId
                });

        await ensureReleased();

        const sessionAuthority =
            createLoanSessionAuthority({

                assertDatabaseIdentity,

                async authorizeOperation(
                    client,
                    scope,
                    mappedOperation
                ) {

                    if (

                        mappedOperation !== "SAVE" ||

                        scope?.role !== "OWNER" ||

                        await isReleased() !== true

                    ) {

                        return {

                            readAllowed: false,

                            writeAllowed: false
                        };
                    }

                    const permission =
                        await authorizeOperation(

                            client,

                            scope,

                            "SAVE"
                        );

                    const documentAllowed =

                        permission?.readAllowed
                            === true &&

                        permission?.writeAllowed
                            === true &&

                        await authorizeDocumentWrite(

                            client,

                            scope,

                            operation

                        ) === true;

                    return Object.freeze({

                        readAllowed:

                            permission?.readAllowed
                                === true,

                        writeAllowed:
                            documentAllowed
                    });
                }
            });

        const client = await pool.connect();

        let transactionOpen = false;

        let commitAttempted = false;

        let discardConnection = true;

        try {

            await client.query("BEGIN");

            transactionOpen = true;

            discardConnection = false;

            await client.query(

                "SET TRANSACTION ISOLATION LEVEL READ COMMITTED"
            );

            await client.query(

                "SET LOCAL search_path=pg_catalog,public"
            );

            await client.query(

                "SET LOCAL statement_timeout='15s'"
            );

            await client.query(

                "SET LOCAL lock_timeout='5s'"
            );

            const role = await client.query(`

                SELECT

                    current_user AS role,

                    rolsuper,

                    rolbypassrls,

                    pg_has_role(

                        current_user,

                        'paisarule_api_runtime',

                        'USAGE'

                    ) AS inherited

                FROM pg_catalog.pg_roles

                WHERE rolname=current_user
            `);

            if (

                role.rowCount !== 1 ||

                role.rows[0].role !==
                    "paisarule_api_login" ||

                role.rows[0].rolsuper !== false ||

                role.rows[0].rolbypassrls !== false ||

                role.rows[0].inherited !== true

            ) {

                fail("UNSAFE_DOCUMENT_DATABASE_ROLE");
            }

            const verified =
                await sessionAuthority
                    .authenticateTransaction(

                        client,

                        authorization,

                        "SAVE",

                        requiredScope
                    );

            if (

                verified.authenticated !== true ||

                verified.authorized !== true ||

                verified.writeAllowed !== true ||

                verified.scope?.role !== "OWNER"

            ) {

                fail("DOCUMENT_WRITE_NOT_ALLOWED");
            }

            const scope = Object.freeze({

                ownerId:
                    verified.scope.ownerId,

                businessId:
                    verified.scope.businessId,

                branchId:
                    verified.scope.branchId
            });

            await ensureReleased();

            await client.query(`

                SELECT

                    set_config(

                        'paisarule.owner_id',

                        $1,true
                    ),

                    set_config(

                        'paisarule.business_id',

                        $2,true
                    ),

                    set_config(

                        'paisarule.branch_id',

                        $3,true
                    )

            `, [

                scope.ownerId,

                scope.businessId,

                scope.branchId
            ]);

            async function verifyTransaction(
                actualClient,
                actualScope
            ) {

                if (

                    !transactionOpen ||

                    actualClient !== client ||

                    !sameScope(actualScope, scope) ||

                    await isReleased() !== true

                ) {

                    return false;
                }

                const result =
                    await client.query(`

                        SELECT

                            current_setting(

                                'paisarule.owner_id',

                                true

                            ) AS owner,

                            current_setting(

                                'paisarule.business_id',

                                true

                            ) AS business,

                            current_setting(

                                'paisarule.branch_id',

                                true

                            ) AS branch,

                            current_setting(

                                'transaction_read_only'

                            ) AS read_only
                    `);

                if (result.rowCount !== 1) {

                    return false;
                }

                const row = result.rows[0];

                return (

                    row.owner === scope.ownerId &&

                    row.business ===
                        scope.businessId &&

                    row.branch === scope.branchId &&

                    row.read_only === "off"
                );
            }

            const repositoryOptions = {

                    client,

                    authority: Object.freeze({

                        authenticated:
                            verified.authenticated,

                        authorized:
                            verified.authorized,

                        sessionActive:
                            verified.authenticated,

                        writeAllowed:
                            verified.writeAllowed,

                        releaseApproved: true,

                        scope
                    }),

                    policy: sizePolicy,

                    verifyTransaction,

                    async resolveCustomer({

                        client: actualClient,

                        scope: actualScope,

                        customerId

                    }) {

                        if (

                            await verifyTransaction(

                                actualClient,

                                actualScope

                            ) !== true

                        ) {

                            fail(
                                "DOCUMENT_TRANSACTION_REQUIRED"
                            );
                        }

                        const found =
                            await client.query(`

                                SELECT

                                    owner_id,

                                    business_id,

                                    branch_id,

                                    customer_id,

                                    profile

                                FROM
                                    public.paisarule_customers

                                WHERE owner_id=$1

                                  AND business_id=$2

                                  AND branch_id=$3

                                  AND customer_id=$4


                            `, [

                                scope.ownerId,

                                scope.businessId,

                                scope.branchId,

                                customerId
                            ]);

                        if (found.rowCount !== 1) {

                            return null;
                        }

                        const row = found.rows[0];

                        if (

                            row.owner_id !==
                                scope.ownerId ||

                            row.business_id !==
                                scope.businessId ||

                            row.branch_id !==
                                scope.branchId ||

                            row.customer_id !==
                                customerId

                        ) {

                            fail(
                                "DOCUMENT_CUSTOMER_SCOPE_MISMATCH"
                            );
                        }

                        // Actual database profile,
                        // not client eligibility flags.

                        const customer =
                            resolveLoanCustomer(
                                row.profile
                            );

                        if (
                            customer.customerId !==
                            customerId
                        ) {

                            fail(
                                "DOCUMENT_CUSTOMER_SCOPE_MISMATCH"
                            );
                        }

                        return Object.freeze({

                            ...scope,

                            customerId:
                                customer.customerId,

                            active: true
                        });
                    }
                };
            const repository = createLoanDocumentRepository(repositoryOptions);

            let result;

            switch (operation) {

                case "RESERVE_AND_CLAIM":

                    result =
                        await repository
                            .reserveAndClaim(
                                immutableInput
                            );

                    break;

                case "MARK_RECONCILIATION":

                    result =
                        await repository
                            .markReconciliation(
                                immutableInput
                            );

                    break;

                case "CONFIRM_STORED_ORIGINAL":

                    result =
                        await repository
                            .confirmStoredOriginal(
                                immutableInput
                            );

                    break;
            }

            // Revalidate actual session and
            // owner policy before durable COMMIT.

            const finalAuthority =
                await sessionAuthority
                    .authenticateTransaction(

                        client,

                        authorization,

                        "SAVE",

                        scope
                    );

            if (

                finalAuthority.authenticated !== true ||

                finalAuthority.authorized !== true ||

                finalAuthority.writeAllowed !== true ||

                !sameScope(
                    finalAuthority.scope,
                    scope
                )

            ) {

                fail("DOCUMENT_FINAL_AUTHORITY_DENIED");
            }

            if (

                await verifyTransaction(
                    client,
                    scope
                ) !== true

            ) {

                fail(
                    "DOCUMENT_TRANSACTION_REQUIRED"
                );
            }

            await ensureReleased();

            // PAISARULE_CUSTOMER_PRECOMMIT_RECHECK
            // Preserve the restricted Customer SELECT privilege.
            // Existing Owner/session locks remain held.
            const finalCustomerId = operation === "RESERVE_AND_CLAIM"
                ? immutableInput.customerId
                : immutableInput.metadata.customerId;

            const finalCustomer = await repositoryOptions.resolveCustomer({
                client,
                scope,
                customerId: finalCustomerId
            });

            if (!finalCustomer ||
                finalCustomer.active !== true ||
                finalCustomer.customerId !== finalCustomerId ||
                !sameScope(finalCustomer, scope)) {
                fail("DOCUMENT_CUSTOMER_NOT_AVAILABLE");
            }

            await ensureReleased();

            commitAttempted = true;

            const committed =
                await client.query("COMMIT");

            if (
                committed.command !== "COMMIT"
            ) {

                fail("DOCUMENT_COMMIT_NOT_CONFIRMED");
            }

            transactionOpen = false;

            return result;

        } catch (error) {

            if (transactionOpen) {

                try {

                    await client.query("ROLLBACK");

                    transactionOpen = false;

                } catch {

                    discardConnection = true;
                }
            }

            if (commitAttempted) {

                discardConnection = true;

                fail(
                    "DOCUMENT_COMMIT_OUTCOME_UNKNOWN"
                );
            }

            throw error;

        } finally {

            client.release(discardConnection);
        }
    }

    return Object.freeze({execute});
}

module.exports = Object.freeze({

    createLoanDocumentAuthenticatedTransaction
});