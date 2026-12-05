"use strict";

// PAISARULE D521 - Private original document reader.
// Internal use only inside an authenticated read transaction.
// Never accept a browser-supplied storage key.

const integrity = require(
    "./paisaruleLoanDocumentIntegrity.D521.js"
);

const mapper = require(
    "./paisaruleLoanDocumentRowMapper.D521.js"
);

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function fail(code) {
    const error = new Error(code);
    error.code = code;
    throw error;
}

function createLoanDocumentOriginalReader({
    client,
    scope,
    storage,
    policy,
    verifyTransaction,
    isReleased
} = {}) {

    if (
        typeof client?.query !== "function" ||
        typeof storage?.readOriginal !== "function" ||
        typeof verifyTransaction !== "function" ||
        typeof isReleased !== "function" ||
        scope?.role !== "OWNER"
    ) {
        fail("DOCUMENT_READ_AUTHORITY_REQUIRED");
    }

    if (
        !Number.isSafeInteger(policy?.maxFileBytes) ||
        policy.maxFileBytes < 1 ||
        policy.maxFileBytes > 8388608
    ) {
        fail("DOCUMENT_SIZE_POLICY_REQUIRED");
    }

    const sizePolicy = Object.freeze({
        maxFileBytes: policy.maxFileBytes
    });

    const tenant = Object.freeze([
        scope.ownerId,
        scope.businessId,
        scope.branchId
    ]);

    if (!tenant.every(id =>
        typeof id === "string" && UUID.test(id)
    )) {
        fail("INVALID_DOCUMENT_READ_SCOPE");
    }

    async function ensureAuthority() {

        if (await isReleased() !== true) {
            fail("DOCUMENT_CLOUD_NOT_RELEASED");
        }

        if (
            await verifyTransaction(client, scope)
                !== true
        ) {
            fail("DOCUMENT_READ_AUTHORITY_REQUIRED");
        }
    }

    async function readOriginal(input) {

        if (
            !input ||
            typeof input !== "object" ||
            Array.isArray(input) ||
            Object.keys(input).length !== 3 ||
            !["loanId","customerId","mediaId"].every(
                key => Object.hasOwn(input,key)
            ) ||
            !UUID.test(input.loanId) ||
            !UUID.test(input.mediaId) ||
            typeof input.customerId !== "string" ||
            !/^PAISA-CUS-(?!000000$)\d{6}$/.test(
                input.customerId
            )
        ) {
            fail("INVALID_DOCUMENT_READ_INPUT");
        }

        await ensureAuthority();

        const result = await client.query(`
            SELECT d.*

            FROM public.paisarule_loan_documents d

            INNER JOIN public.paisarule_loans l
              ON l.owner_id = d.owner_id
             AND l.business_id = d.business_id
             AND l.branch_id = d.branch_id
             AND l.loan_id = d.loan_id
             AND l.customer_id = d.customer_id
             AND l.source_draft_id = d.draft_id

            WHERE d.owner_id = $1
              AND d.business_id = $2
              AND d.branch_id = $3
              AND d.customer_id = $4
              AND d.loan_id = $5
              AND d.media_id = $6
              AND d.request_id IS NOT NULL
              AND d.status = 'VERIFIED'
              AND d.reconciliation_required = FALSE
              AND d.stored_bytes = d.original_bytes
              AND d.stored_sha256 = d.original_sha256
        `,[
            ...tenant,
            input.customerId,
            input.loanId,
            input.mediaId
        ]);

        if (result.rowCount !== 1) {
            fail("DOCUMENT_NOT_AVAILABLE");
        }

        const row = result.rows[0];

        const record = mapper.mapDocumentRow(
            row,
            scope,
            sizePolicy
        );

        if (
            record.loanId !== input.loanId ||
            record.customerId !== input.customerId ||
            record.mediaId !== input.mediaId ||
            record.status !== "VERIFIED" ||
            row.reconciliation_required !== false
        ) {
            fail("DOCUMENT_READ_IDENTITY_MISMATCH");
        }

        const metadata = integrity.validateMetadata({
            mediaId: record.mediaId,
            documentId: record.documentId,
            requestId: record.requestId,
            draftId: record.draftId,
            customerId: record.customerId,
            categoryId: record.categoryId,
            originalName: record.originalName,
            name: record.name,
            mimeType: record.mimeType,
            size: Number(row.original_bytes),
            sha256: row.original_sha256
        },sizePolicy);

        const key =
            integrity.createPrivateStorageIdentity(
                scope,
                metadata,
                sizePolicy
            );

        if (
            record.storageKey !== key ||
            record.verifiedSize !== metadata.size ||
            record.verifiedSha256 !== metadata.sha256
        ) {
            fail("DOCUMENT_STORAGE_IDENTITY_MISMATCH");
        }

        await ensureAuthority();

        const stored = await storage.readOriginal({
            key,
            maxBytes: metadata.size
        });

        if (
            !stored ||
            stored.key !== key ||
            !Buffer.isBuffer(stored.bytes)
        ) {
            fail("DOCUMENT_ORIGINAL_NOT_AVAILABLE");
        }

        const bytes = Buffer.from(stored.bytes);

        integrity.verifyOriginalBytes(
            bytes,
            metadata,
            sizePolicy
        );

        await ensureAuthority();

        // Storage keys and storage credentials
        // must never appear in the response.

        return Object.freeze({
            mediaId: metadata.mediaId,
            loanId: input.loanId,
            customerId: input.customerId,
            originalName: metadata.originalName,
            mimeType: metadata.mimeType,
            size: metadata.size,
            sha256: metadata.sha256,
            base64: bytes.toString("base64")
        });
    }

    return Object.freeze({readOriginal});
}

module.exports = Object.freeze({
    createLoanDocumentOriginalReader
});