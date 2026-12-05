"use strict";

function fail(code) {
    const error = Error(code);
    error.code = code;
    throw error;
}

function toDatabaseState(status) {

    switch (status) {

        case "PENDING":
            return Object.freeze({
                status: "CREATED",
                reconciliationRequired: false
            });

        case "UPLOADING":
            return Object.freeze({
                status: "UPLOADING",
                reconciliationRequired: false
            });

        case "RECONCILIATION_REQUIRED":
            return Object.freeze({
                status: "UPLOADING",
                reconciliationRequired: true
            });

        case "VERIFIED":
            return Object.freeze({
                status: "VERIFIED",
                reconciliationRequired: false
            });

        default:
            fail("INVALID_DOCUMENT_LIFECYCLE_STATE");
    }
}

function fromDatabaseState(row) {

    if (
        !row ||
        typeof row !== "object" ||
        typeof row.reconciliationRequired !== "boolean"
    ) {
        fail("INVALID_DATABASE_DOCUMENT_STATE");
    }

    if (row.requestId == null) {
        fail("LEGACY_DOCUMENT_RECONCILIATION_REQUIRED");
    }

    if (
        row.reconciliationRequired &&
        row.status !== "UPLOADING"
    ) {
        fail("INVALID_DATABASE_DOCUMENT_STATE");
    }

    switch (row.status) {

        case "CREATED":
            return "PENDING";

        case "UPLOADING":
            return row.reconciliationRequired
                ? "RECONCILIATION_REQUIRED"
                : "UPLOADING";

        case "VERIFIED":
            return "VERIFIED";

        case "ABORTED":
            fail("DOCUMENT_UPLOAD_ABORTED");

        default:
            fail("INVALID_DATABASE_DOCUMENT_STATE");
    }
}

module.exports = Object.freeze({
    toDatabaseState,
    fromDatabaseState
});