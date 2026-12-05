"use strict";

// PAISARULE D521 - PRIVATE STORAGE COORDINATOR
// Internal server module only.
// Requires authenticated transaction and trusted storage.
// Storage adapter must enforce atomic create-if-absent.
// No automatic overwrite or deletion.

const integrity = require("./paisaruleLoanDocumentIntegrity.D521.js");
const lifecycle = require("./paisaruleLoanDocumentLifecycle.D521.js");

function fail(code) {
    const error = new Error(code);
    error.code = code;
    throw error;
}

function createLoanDocumentStorageCoordinator({
    transaction, storage, policy, isReleased
} = {}) {

    if (typeof transaction?.execute !== "function" ||
        typeof storage?.putIfAbsent !== "function" ||
        typeof storage?.readOriginal !== "function" ||
        typeof isReleased !== "function") {
        fail("DOCUMENT_STORAGE_DEPENDENCIES_REQUIRED");
    }

    if (!Number.isSafeInteger(policy?.maxFileBytes) ||
        policy.maxFileBytes < 1) {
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

    async function upload({
        authorization, expectedScope, metadata: raw, bytes: original
    } = {}) {

        const metadata = integrity.validateMetadata(raw, sizePolicy);

        if (typeof authorization !== "string" ||
            !/^Bearer [a-f0-9]{64}$/.test(authorization)) {
            fail("LOAN_SESSION_REQUIRED");
        }

        if (!Buffer.isBuffer(original) ||
            original.length !== metadata.size) {
            fail("ORIGINAL_DOCUMENT_BYTES_REQUIRED");
        }

        const bytes = Buffer.from(original);
        integrity.verifyOriginalBytes(bytes, metadata, sizePolicy);

        const scope = integrity.validateVerifiedScope(expectedScope);

        async function execute(operation, input) {
            await ensureReleased();
            return transaction.execute({
                authorization,
                expectedScope: scope,
                operation, input
            });
        }

        const reserved = await execute("RESERVE_AND_CLAIM", metadata);
        const record = reserved?.record;
        const action = reserved?.action;

        const key = [
            "loans", scope.ownerId, scope.businessId,
            scope.branchId, metadata.mediaId, "original"
        ].join("/");

        if (!record ||
            record.mediaId !== metadata.mediaId ||
            record.requestId !== metadata.requestId ||
            record.draftId !== metadata.draftId ||
            record.customerId !== metadata.customerId ||
            record.documentId !== metadata.documentId ||
            record.requestFingerprint !== lifecycle.fingerprint(metadata) ||
            record.storageKey !== key ||
            !Number.isSafeInteger(record.revision)) {
            fail("DOCUMENT_RESERVATION_IDENTITY_MISMATCH");
        }

        if (!["UPLOAD_CLAIMED", "RECONCILE_REQUIRED",
            "RETURN_CONFIRMED"].includes(action)) {
            fail("DOCUMENT_STORAGE_ACTION_INVALID");
        }

        if (action === "UPLOAD_CLAIMED" && record.status !== "UPLOADING") {
            fail("DOCUMENT_STORAGE_STATE_INVALID");
        }

        if (action === "RETURN_CONFIRMED" &&
            !lifecycle.canLinkToDraft(record)) {
            fail("DOCUMENT_STORAGE_STATE_INVALID");
        }

        if (action === "RECONCILE_REQUIRED" &&
            !["UPLOADING", "RECONCILIATION_REQUIRED"].includes(record.status)) {
            fail("DOCUMENT_STORAGE_STATE_INVALID");
        }

        let storedBytes;

        try {
            await ensureReleased();

            if (action === "UPLOAD_CLAIMED") {
                await storage.putIfAbsent({
                    key, bytes: Buffer.from(bytes),
                    mimeType: metadata.mimeType,
                    sha256: metadata.sha256
                });
            }

            await ensureReleased();

            const stored = await storage.readOriginal({
                key, maxBytes: metadata.size
            });

            if (!stored || stored.key !== key ||
                !Buffer.isBuffer(stored.bytes) ||
                stored.bytes.length !== metadata.size) {
                fail("STORED_ORIGINAL_NOT_CONFIRMED");
            }

            storedBytes = Buffer.from(stored.bytes);
            integrity.verifyOriginalBytes(storedBytes, metadata, sizePolicy);

        } catch (error) {

            if (action === "UPLOAD_CLAIMED") {
                try {
                    await execute("MARK_RECONCILIATION", {
                        metadata, expectedRevision: record.revision
                    });
                } catch {
                    // Preserve ambiguous state. Never retry upload here.
                }
            }

            fail("DOCUMENT_STORAGE_RECONCILIATION_REQUIRED");
        }

        // Do not downgrade a verified record after a lost response.
        // Database confirmation failures are reconciled by request ID.

        const confirmed = await execute("CONFIRM_STORED_ORIGINAL", {
            metadata, expectedRevision: record.revision,
            storedBytes, trustedStorageKey: key
        });

        if (!confirmed ||
            confirmed.mediaId !== metadata.mediaId ||
            confirmed.requestId !== metadata.requestId ||
            confirmed.storageKey !== key ||
            confirmed.verifiedSize !== metadata.size ||
            confirmed.verifiedSha256 !== metadata.sha256 ||
            !lifecycle.canLinkToDraft(confirmed)) {
            fail("DOCUMENT_CONFIRMATION_MISMATCH");
        }

        return Object.freeze({
            status: "VERIFIED",
            record: confirmed
        });
    }

    return Object.freeze({upload});
}

module.exports = Object.freeze({
    createLoanDocumentStorageCoordinator
});