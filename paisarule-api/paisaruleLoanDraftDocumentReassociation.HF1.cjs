"use strict";

function fail(code) {
    const error = new Error(code);
    error.code = code;
    throw error;
}

const CUSTOMER =
    /^PAISA-CUS-(?!000000$)\d{6}$/;

const ASSOCIATION_SQL = "-- ISOLATED CANDIDATE ONLY.\n-- Do not execute against production.\n-- Requires authenticated transaction and locked draft.\n-- Original request fingerprint must remain immutable.\n-- Requires separate association-aware mapper integration.\n\nUPDATE public.paisarule_loan_documents\nSET upload_customer_id = COALESCE(upload_customer_id, customer_id),\n    customer_id = $6,\n    revision = revision + 1,\n    updated_at = GREATEST(updated_at, clock_timestamp())\nWHERE owner_id = $1\n  AND business_id = $2\n  AND branch_id = $3\n  AND draft_id = $4\n  AND customer_id = $5\n  AND media_id = $7\n  AND revision = $8\n  AND request_fingerprint = $9\n  AND customer_id \u003c\u003e $6\n  AND request_id IS NOT NULL\n  AND loan_id IS NULL\n  AND status = \u0027VERIFIED\u0027\n  AND reconciliation_required = FALSE\n  AND stored_bytes = original_bytes\n  AND stored_sha256 = original_sha256\n  AND revision \u003c 9007199254740991\nRETURNING *;";

async function reassociateDraftDocuments({
    client,
    scope,
    lockedDraft,
    nextCustomerId,
    verifyTransactionScope,
    resolveActiveCustomer,
    mapDocumentRow
}) {
    if (
        !client ||
        typeof client.query !== "function" ||
        typeof verifyTransactionScope !== "function" ||
        typeof resolveActiveCustomer !== "function" ||
        typeof mapDocumentRow !== "function"
    ) {
        fail("DOCUMENT_TRANSITION_DEPENDENCIES_REQUIRED");
    }

    await verifyTransactionScope();

    if (
        !lockedDraft ||
        lockedDraft.owner_id !== scope.ownerId ||
        lockedDraft.business_id !== scope.businessId ||
        lockedDraft.branch_id !== scope.branchId ||
        lockedDraft.status !== "UNFINISHED"
    ) {
        fail("DOCUMENT_TRANSITION_DRAFT_DENIED");
    }

    const oldCustomerId =
        lockedDraft.draft_payload?.customerId ?? null;

    if (oldCustomerId === nextCustomerId) {
        return Object.freeze({ changed: 0 });
    }

    if (lockedDraft.mode !== "STANDARD") {
        fail("DOCUMENT_TRANSITION_MODE_DENIED");
    }

    const keys = [
        scope.ownerId,
        scope.businessId,
        scope.branchId,
        lockedDraft.draft_id
    ];

    const selected = await client.query(`
        SELECT *
        FROM public.paisarule_loan_documents
        WHERE owner_id=$1
          AND business_id=$2
          AND branch_id=$3
          AND draft_id=$4
        ORDER BY media_id
        FOR UPDATE
    `, keys);

    const eligible = [];

    // Validate every document before updating any.
    for (const row of selected.rows) {

        if (row.loan_id !== null) {
            fail("FINAL_LOAN_DOCUMENT_IMMUTABLE");
        }

        if (row.status === "ABORTED") {
            continue;
        }

        if (
            row.status !== "VERIFIED" ||
            row.reconciliation_required !== false
        ) {
            fail("DOCUMENT_TRANSITION_UPLOAD_PENDING");
        }

        if (
            !oldCustomerId ||
            row.customer_id !== oldCustomerId ||
            !row.request_id
        ) {
            fail("DOCUMENT_TRANSITION_IDENTITY_MISMATCH");
        }

        const record = mapDocumentRow(row);

        if (
            record.status !== "VERIFIED" ||
            record.customerId !== oldCustomerId ||
            !Number.isSafeInteger(record.revision) ||
            record.revision >= Number.MAX_SAFE_INTEGER
        ) {
            fail("DOCUMENT_TRANSITION_RECORD_INVALID");
        }

        eligible.push({ row, record });
    }

    if (nextCustomerId === null) {
        if (eligible.length !== 0) {
            fail("DOCUMENT_TRANSITION_CUSTOMER_REQUIRED");
        }
        return Object.freeze({changed:0});
    }

    if (
        typeof nextCustomerId !== "string" ||
        !CUSTOMER.test(nextCustomerId)
    ) {
        fail("DOCUMENT_TRANSITION_CUSTOMER_INVALID");
    }

    const customer = await resolveActiveCustomer({
        client,
        scope,
        customerId: nextCustomerId
    });

    if (
        !customer ||
        customer.ownerId !== scope.ownerId ||
        customer.businessId !== scope.businessId ||
        customer.branchId !== scope.branchId ||
        customer.customerId !== nextCustomerId ||
        customer.active !== true
    ) {
        fail("DOCUMENT_TRANSITION_CUSTOMER_DENIED");
    }


    for (const { row, record } of eligible) {

        const updated = await client.query(
            ASSOCIATION_SQL,
            [
                ...keys,
                oldCustomerId,
                nextCustomerId,
                row.media_id,
                record.revision,
                row.request_fingerprint
            ]
        );

        if (
            updated.rowCount !== 1 ||
            updated.rows.length !== 1
        ) {
            fail("DOCUMENT_TRANSITION_WRITE_CONFLICT");
        }

        const actual = updated.rows[0];
        const confirmed = mapDocumentRow(actual);

        const immutable = [
            "owner_id",
            "business_id",
            "branch_id",
            "media_id",
            "draft_id",
            "document_id",
            "request_id",
            "category_id",
            "original_name",
            "file_name",
            "mime_type",
            "original_bytes",
            "original_sha256",
            "stored_bytes",
            "stored_sha256",
            "object_key",
            "request_fingerprint",
            "status",
            "loan_id",
            "attempt_count",
            "reconciliation_required"
        ];

        for (const field of immutable) {
            if (actual[field] !== row[field]) {
                fail("DOCUMENT_TRANSITION_IMMUTABLE_MISMATCH");
            }
        }

        if (
            confirmed.customerId !== nextCustomerId ||
            confirmed.revision !== record.revision + 1 ||
            actual.upload_customer_id !==
                (row.upload_customer_id ?? oldCustomerId)
        ) {
            fail("DOCUMENT_TRANSITION_CONFIRMATION_FAILED");
        }
    }

    // Caller owns COMMIT and ROLLBACK.
    await verifyTransactionScope();

    const finalCustomer = await resolveActiveCustomer({
        client,
        scope,
        customerId:nextCustomerId
    });

    if (!finalCustomer ||
        finalCustomer.ownerId !== scope.ownerId ||
        finalCustomer.businessId !== scope.businessId ||
        finalCustomer.branchId !== scope.branchId ||
        finalCustomer.customerId !== nextCustomerId ||
        finalCustomer.active !== true) {
        fail("DOCUMENT_TRANSITION_CUSTOMER_REVALIDATION_DENIED");
    }

    return Object.freeze({
        changed: eligible.length
    });
}

module.exports = Object.freeze({
    reassociateDraftDocuments
});