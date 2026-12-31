"use strict";

// PAISARULE D521 - PRIVATE DOCUMENT REPOSITORY
//
// Internal server module only.
// Caller MUST supply an authenticated transaction,
// trusted authority, and actual customer resolver.
//
// This module never starts or commits transactions.
// No R2 network calls are made while holding DB locks.

const integrity = require(
    "./paisaruleLoanDocumentIntegrity.D521.js"
);

const authorization = require(
    "./paisaruleLoanDocumentAuthorization.D521.js"
);

const lifecycle = require(
    "./paisaruleLoanDocumentLifecycle.D521.js"
);

const mapper = require(
    "./paisaruleLoanDocumentRowMapper.D521.js"
);

const sql = require(
    "./paisaruleLoanDocumentRepositorySql.D521.js"
);

function fail(code) {

    const error = new Error(code);

    error.code = code;

    throw error;
}

function createLoanDocumentRepository({

    client,
    authority,
    policy,
    verifyTransaction,
    resolveCustomer

} = {}) {

    if (

        !client ||

        typeof client.query !== "function" ||

        typeof verifyTransaction !== "function" ||

        typeof resolveCustomer !== "function"

    ) {

        fail("DOCUMENT_REPOSITORY_DEPENDENCIES_REQUIRED");
    }

    if (

        !policy ||

        !Number.isSafeInteger(policy.maxFileBytes) ||

        policy.maxFileBytes < 1

    ) {

        fail("DOCUMENT_SIZE_POLICY_REQUIRED");
    }

    const trustedAuthority = Object.freeze({

        ...authority,

        scope: integrity.validateVerifiedScope(
            authority?.scope
        )
    });

    const scope = trustedAuthority.scope;

    const sizePolicy = Object.freeze({

        maxFileBytes: policy.maxFileBytes
    });

    const scopeArgs = [

        scope.ownerId,

        scope.businessId,

        scope.branchId
    ];

    async function ensureTransaction() {

        authorization.verifyAuthority(
            trustedAuthority,
            "UPLOAD"
        );

        if (

            await verifyTransaction(
                client,
                scope
            ) !== true

        ) {

            fail("DOCUMENT_TRANSACTION_REQUIRED");
        }
    }

    async function query(statement, parameters) {

        await ensureTransaction();

        return client.query(
            statement,
            parameters
        );
    }

    async function one(statement, parameters) {

        const result = await query(
            statement,
            parameters
        );

        if (result.rowCount !== 1) {

            fail("DOCUMENT_DATABASE_ROW_CONFLICT");
        }

        return result.rows[0];
    }

    function map(row) {

        return mapper.mapDocumentRow(

            row,

            scope,

            sizePolicy
        );
    }

    function normalize(input) {

        return integrity.validateMetadata(

            input,

            sizePolicy
        );
    }

    async function loadParent(metadata) {

        const row = await one(

            sql.LOCK_DRAFT,

            [

                ...scopeArgs,

                metadata.draftId
            ]
        );

        const draft = {

            ownerId: row.owner_id,

            businessId: row.business_id,

            branchId: row.branch_id,

            draftId: row.draft_id,

            customerId:
                row.draft_payload?.customerId,

            mode: row.mode,

            status: row.status
        };

        if (

            draft.mode !== "STANDARD" ||

            draft.status !== "UNFINISHED"

        ) {

            fail("DOCUMENT_DRAFT_NOT_AVAILABLE");
        }

        const customer = await resolveCustomer({

            client,

            scope,

            customerId: metadata.customerId
        });

        const input = {

            authority: trustedAuthority,

            metadata,

            draft,

            customer,

            policy: sizePolicy
        };

        authorization.authorizeUpload(input);

        return input;
    }

    async function loadExisting(metadata) {

        const row = await one(

            sql.FIND_MEDIA_FOR_UPDATE,

            [

                ...scopeArgs,

                metadata.mediaId
            ]
        );

        const record = map(row);

        if (

            record.mediaId !== metadata.mediaId ||

            record.documentId !== metadata.documentId ||

            record.requestId !== metadata.requestId ||

            record.draftId !== metadata.draftId ||

            record.customerId !== metadata.customerId ||

            record.requestFingerprint !==
                lifecycle.fingerprint(metadata) ||

            record.loanId !== null

        ) {

            fail("DOCUMENT_REQUEST_IDENTITY_MISMATCH");
        }

        return record;
    }

    function revisionArguments(record) {

        return [

            ...scopeArgs,

            record.mediaId,

            record.revision,

            record.requestFingerprint
        ];
    }

    function requireRevision(record, expectedRevision) {

        if (

            !Number.isSafeInteger(expectedRevision) ||

            record.revision !== expectedRevision

        ) {

            fail("UPLOAD_REVISION_CONFLICT");
        }
    }

    async function reserveAndClaim(rawMetadata) {

        await ensureTransaction();

        const metadata = normalize(rawMetadata);

        const input = await loadParent(metadata);

        const decision =
            authorization.authorizeUpload(input);

        const reservation =
            lifecycle.reserveUpload(input);

        const inserted = await query(

            sql.RESERVE,

            mapper.reservationParameters(

                decision,

                sizePolicy
            )
        );

        let record;

        if (inserted.rowCount === 1) {

            record = map(inserted.rows[0]);

        } else if (inserted.rowCount === 0) {

            record = map(

                await one(

                    sql.FIND_REQUEST_FOR_UPDATE,

                    [

                        ...scopeArgs,

                        metadata.requestId
                    ]
                )
            );

        } else {

            fail("DOCUMENT_RESERVATION_CONFLICT");
        }

        if (
            record.mediaId !== metadata.mediaId ||
            record.documentId !== metadata.documentId ||
            record.requestId !== metadata.requestId ||
            record.draftId !== metadata.draftId ||
            record.customerId !== metadata.customerId ||
            record.loanId !== null
        ) {
            fail("DOCUMENT_REQUEST_IDENTITY_MISMATCH");
        }

const replay = lifecycle.reserveUpload(

            input,

            record
        );

        if (

            record.requestFingerprint !==

                reservation.record.requestFingerprint ||

            record.loanId !== null

        ) {

            fail("DOCUMENT_REQUEST_IDENTITY_MISMATCH");
        }

        if (replay.action === "RETURN_CONFIRMED") {

            return Object.freeze({

                action: "RETURN_CONFIRMED",

                record
            });
        }

        if (replay.action === "RECONCILE_REQUIRED") {

            return Object.freeze({

                action: "RECONCILE_REQUIRED",

                record
            });
        }

        const expected = lifecycle.claimUpload(

            record,

            record.revision,

            input
        );

        const claimed = map(

            await one(

                sql.CLAIM,

                revisionArguments(record)
            )
        );

        if (

            claimed.status !== expected.status ||

            claimed.revision !== expected.revision ||

            claimed.attemptCount !== expected.attemptCount

        ) {

            fail("DOCUMENT_CLAIM_STATE_MISMATCH");
        }

        return Object.freeze({

            action: "UPLOAD_CLAIMED",

            record: claimed
        });
    }

    async function markReconciliation({

        metadata: rawMetadata,

        expectedRevision

    } = {}) {

        await ensureTransaction();

        const metadata = normalize(rawMetadata);

        const input = await loadParent(metadata);

        const record = await loadExisting(metadata);

        lifecycle.reserveUpload(input, record);

        requireRevision(
            record,
            expectedRevision
        );

        const expected =
            lifecycle.markReconciliation(

                record,

                expectedRevision
            );

        const actual = map(

            await one(

                sql.MARK_RECONCILIATION,

                revisionArguments(record)
            )
        );

        if (

            actual.status !== expected.status ||

            actual.revision !== expected.revision

        ) {

            fail("DOCUMENT_RECONCILIATION_STATE_MISMATCH");
        }

        return actual;
    }

    async function confirmStoredOriginal({

        metadata: rawMetadata,

        expectedRevision,

        storedBytes,

        trustedStorageKey

    } = {}) {

        await ensureTransaction();

        const metadata = normalize(rawMetadata);

        // Snapshot bytes before any further awaits.
        // Only trusted storage adapters may call this.

        if (

            !Buffer.isBuffer(storedBytes) ||

            storedBytes.length !== metadata.size

        ) {

            fail("ORIGINAL_DOCUMENT_BYTES_REQUIRED");
        }

        const bytes = Buffer.from(storedBytes);

        integrity.verifyOriginalBytes(

            bytes,

            metadata,

            sizePolicy
        );

        const input = await loadParent(metadata);

        const record = await loadExisting(metadata);

        lifecycle.reserveUpload(input, record);

        if (trustedStorageKey !== record.storageKey) {

            fail("STORED_DOCUMENT_KEY_MISMATCH");
        }

        requireRevision(

            record,

            expectedRevision
        );

        if (record.status === "VERIFIED") {

            if (!lifecycle.canLinkToDraft(record)) {

                fail("DOCUMENT_VERIFICATION_INVALID");
            }

            return record;
        }

        const expected =
            lifecycle.verifyStoredOriginal({

                record,

                expectedRevision,

                input,

                storedBytes: bytes,

                trustedStorageKey
            });

        const actual = map(

            await one(

                sql.VERIFY_ORIGINAL,

                [

                    ...revisionArguments(record),

                    record.storageKey,

                    expected.verifiedSize,

                    expected.verifiedSha256
                ]
            )
        );

        if (

            actual.revision !== expected.revision ||

            actual.status !== "VERIFIED" ||

            !lifecycle.canLinkToDraft(actual)

        ) {

            fail("DOCUMENT_VERIFICATION_STATE_MISMATCH");
        }

        return actual;
    }

    return Object.freeze({

        reserveAndClaim,

        markReconciliation,

        confirmStoredOriginal
    });
}

module.exports = Object.freeze({

    createLoanDocumentRepository
});