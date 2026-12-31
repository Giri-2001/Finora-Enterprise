"use strict";

const integrity = require(
    "./paisaruleLoanDocumentIntegrity.D521.js"
);

const lifecycle = require(
    "./paisaruleLoanDocumentLifecycle.D521.js"
);

const states = require(
    "./paisaruleLoanDocumentStateMapping.D521.js"
);

function fail(code) {

    const error = Error(code);
    error.code = code;
    throw error;
}

function safeInteger(value, minimum = 0) {

    let number;

    if (typeof value === "number") {

        number = value;

    } else if (
        typeof value === "string" &&
        /^(0|[1-9][0-9]*)$/.test(value)
    ) {

        number = Number(value);

    } else {

        fail("INVALID_DATABASE_INTEGER");
    }

    if (
        !Number.isSafeInteger(number) ||
        number < minimum
    ) {
        fail("INVALID_DATABASE_INTEGER");
    }

    return number;
}

function validHash(value) {

    return typeof value === "string" &&
        /^[a-f0-9]{64}$/.test(value);
}

function timestamp(value) {

    if (
        typeof value !== "string" &&
        !(value instanceof Date)
    ) {
        fail("INVALID_DATABASE_TIMESTAMP");
    }

    const date = new Date(value);

    if (!Number.isFinite(date.getTime())) {
        fail("INVALID_DATABASE_TIMESTAMP");
    }

    return date.toISOString();
}

function mapDocumentRow(
    row,
    verifiedScope,
    policy
) {

    if (
        !row ||
        typeof row !== "object" ||
        Array.isArray(row)
    ) {
        fail("DOCUMENT_DATABASE_ROW_REQUIRED");
    }

    const scope =
        integrity.validateVerifiedScope(
            verifiedScope
        );

    if (
        row.owner_id !== scope.ownerId ||
        row.business_id !== scope.businessId ||
        row.branch_id !== scope.branchId
    ) {
        fail("DATABASE_DOCUMENT_SCOPE_MISMATCH");
    }

    const status = states.fromDatabaseState({
        requestId: row.request_id,
        status: row.status,
        reconciliationRequired:
            row.reconciliation_required
    });

    const metadata =
        integrity.validateMetadata({
            mediaId: row.media_id,
            documentId: row.document_id,
            requestId: row.request_id,
            draftId: row.draft_id,
            customerId: row.customer_id,
            categoryId: row.category_id,
            originalName: row.original_name,
            name: row.file_name,
            mimeType: row.mime_type,
            size: safeInteger(
                row.original_bytes, 1
            ),
            sha256: row.original_sha256
        }, policy);

    const storageKey =
        integrity.createPrivateStorageIdentity(
            scope,
            metadata,
            policy
        );

    if (row.object_key !== storageKey) {
        fail("DATABASE_DOCUMENT_KEY_MISMATCH");
    }

    if (!validHash(row.request_fingerprint)) {
        fail("INVALID_DATABASE_FINGERPRINT");
    }

    // The original request fingerprint remains
    // immutable. This candidate has no rename mutation.

    if (
        row.request_fingerprint !==
        lifecycle.fingerprint({
            ...metadata,
            customerId:
                row.upload_customer_id == null
                    ? metadata.customerId
                    : integrity.validateTextIdentity(
                        row.upload_customer_id
                    )
        })
    ) {
        fail("DATABASE_DOCUMENT_FINGERPRINT_MISMATCH");
    }

    const revision =
        safeInteger(row.revision);

    const attemptCount =
        safeInteger(row.attempt_count);

    if (attemptCount > revision) {
        fail("INVALID_DATABASE_ATTEMPT_COUNT");
    }

    const loanId =
        row.loan_id === null
            ? null
            : integrity.validateTextIdentity(
                row.loan_id
            );

    if (
        loanId !== null &&
        status !== "VERIFIED"
    ) {
        fail("UNVERIFIED_DOCUMENT_LOAN_LINK");
    }

    const createdAt =
        timestamp(row.created_at);

    const updatedAt =
        timestamp(row.updated_at);

    if (
        Date.parse(updatedAt) <
        Date.parse(createdAt)
    ) {
        fail("INVALID_DATABASE_TIMESTAMP_ORDER");
    }

    const record = {
        ...scope,
        ...metadata,
        loanId,
        storageKey,
        requestFingerprint:
            row.request_fingerprint,

        idempotencyKey: [
            scope.ownerId,
            scope.businessId,
            scope.branchId,
            metadata.requestId
        ].join("/"),

        status,
        revision,
        attemptCount,
        createdAt,
        updatedAt
    };

    if (status === "VERIFIED") {

        record.verifiedSize =
            safeInteger(row.stored_bytes, 1);

        record.verifiedSha256 =
            row.stored_sha256;

        record.verifiedAt =
            timestamp(row.verified_at);

        if (
            record.verifiedSize !== metadata.size ||
            record.verifiedSha256 !== metadata.sha256
        ) {
            fail("DATABASE_DOCUMENT_INTEGRITY_MISMATCH");
        }

        if (
            Date.parse(record.verifiedAt) <
                Date.parse(createdAt) ||
            Date.parse(record.verifiedAt) >
                Date.parse(updatedAt)
        ) {
            fail("INVALID_DATABASE_TIMESTAMP_ORDER");
        }

    } else {

        if (
            row.stored_bytes !== null ||
            row.stored_sha256 !== null ||
            row.verified_at !== null
        ) {
            fail("UNVERIFIED_DOCUMENT_HAS_CONFIRMATION");
        }
    }

    return Object.freeze(record);
}

function reservationParameters(
    input,
    policy
) {

    if (!input || typeof input !== "object") {
        fail("DOCUMENT_RESERVATION_REQUIRED");
    }

    const scope =
        integrity.validateVerifiedScope(
            input.scope
        );

    const metadata =
        integrity.validateMetadata(
            input.metadata,
            policy
        );

    const expectedKey =
        integrity.createPrivateStorageIdentity(
            scope,
            metadata,
            policy
        );

    if (
        input.storageKey !== expectedKey
    ) {
        fail("DATABASE_DOCUMENT_KEY_MISMATCH");
    }

    return Object.freeze([
        scope.ownerId,
        scope.businessId,
        scope.branchId,
        metadata.mediaId,
        metadata.draftId,
        metadata.documentId,
        metadata.customerId,
        metadata.requestId,
        metadata.categoryId,
        metadata.originalName,
        metadata.name,
        metadata.mimeType,
        metadata.size,
        metadata.sha256,
        expectedKey,
        lifecycle.fingerprint(metadata)
    ]);
}

module.exports = Object.freeze({
    safeInteger,
    mapDocumentRow,
    reservationParameters
});