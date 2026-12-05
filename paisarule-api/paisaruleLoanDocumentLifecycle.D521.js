"use strict";

const { createHash } = require("node:crypto");

const integrity = require(
  "./paisaruleLoanDocumentIntegrity.D521.js"
);

const authorization = require(
  "./paisaruleLoanDocumentAuthorization.D521.js"
);

const STATUS = Object.freeze({
  PENDING: "PENDING",
  UPLOADING: "UPLOADING",
  RECONCILIATION_REQUIRED: "RECONCILIATION_REQUIRED",
  VERIFIED: "VERIFIED"
});

function fail(code) {
  const error = Error(code);
  error.code = code;
  throw error;
}

function fingerprint(metadata) {

  return createHash("sha256")
    .update(JSON.stringify([
      metadata.mediaId,
      metadata.documentId,
      metadata.requestId,
      metadata.draftId,
      metadata.customerId,
      metadata.categoryId,
      metadata.originalName,
      metadata.name,
      metadata.mimeType,
      metadata.size,
      metadata.sha256
    ]))
    .digest("hex");
}

function requestScopeKey(scope, requestId) {

  return [
    scope.ownerId,
    scope.businessId,
    scope.branchId,
    requestId
  ].join("/");
}

function matchesScope(record, scope) {

  return Boolean(
    record &&
    scope &&
    record.ownerId === scope.ownerId &&
    record.businessId === scope.businessId &&
    record.branchId === scope.branchId
  );
}

function reserveUpload(input, existing = null) {

  const decision =
    authorization.authorizeUpload(input);

  const { scope, metadata, storageKey } =
    decision;

  const requestFingerprint =
    fingerprint(metadata);

  const idempotencyKey =
    requestScopeKey(scope, metadata.requestId);

  if (existing !== null) {

    if (
      !matchesScope(existing, scope) ||
      existing.requestId !== metadata.requestId ||
      existing.idempotencyKey !== idempotencyKey
    ) {
      fail("UPLOAD_REQUEST_SCOPE_MISMATCH");
    }

    if (
      existing.requestFingerprint !==
        requestFingerprint ||
      existing.documentId !== metadata.documentId ||
      existing.mediaId !== metadata.mediaId ||
      existing.storageKey !== storageKey
    ) {
      fail("UPLOAD_IDEMPOTENCY_CONFLICT");
    }

    if (!Object.values(STATUS).includes(
      existing.status
    )) {
      fail("UPLOAD_STATE_INVALID");
    }

    return Object.freeze({
      created: false,
      action:
        existing.status === STATUS.VERIFIED
          ? "RETURN_CONFIRMED"
          : existing.status === STATUS.PENDING
          ? "CLAIM_REQUIRED"
          : "RECONCILE_REQUIRED",
      record: Object.freeze({ ...existing })
    });
  }

  return Object.freeze({
    created: true,
    action: "CLAIM_REQUIRED",
    record: Object.freeze({
      ...scope,
      ...metadata,
      loanId: null,
      storageKey,
      requestFingerprint,
      idempotencyKey,
      status: STATUS.PENDING,
      revision: 0,
      attemptCount: 0
    })
  });
}

function requireRevision(
  record,
  expectedRevision
) {

  if (
    !record ||
    !Number.isSafeInteger(record.revision) ||
    record.revision < 0 ||
    !Number.isSafeInteger(expectedRevision) ||
    record.revision !== expectedRevision
  ) {
    fail("UPLOAD_REVISION_CONFLICT");
  }
}

function advance(record, changes) {

  if (
    record.revision >=
      Number.MAX_SAFE_INTEGER
  ) {
    fail("UPLOAD_REVISION_EXHAUSTED");
  }

  return Object.freeze({
    ...record,
    ...changes,
    revision: record.revision + 1
  });
}

function claimUpload(
  record,
  expectedRevision,
  input
) {

  requireRevision(record, expectedRevision);

  const reservation =
    reserveUpload(input, record);

  if (
    reservation.action !== "CLAIM_REQUIRED" ||
    record.status !== STATUS.PENDING
  ) {
    fail("UPLOAD_CLAIM_NOT_ALLOWED");
  }

  return advance(record, {
    status: STATUS.UPLOADING,
    attemptCount: record.attemptCount + 1
  });
}

function markReconciliation(
  record,
  expectedRevision
) {

  // Internal trusted server transition only.

  requireRevision(record, expectedRevision);

  if (record.status !== STATUS.UPLOADING) {
    fail("UPLOAD_RECONCILIATION_NOT_ALLOWED");
  }

  return advance(record, {
    status: STATUS.RECONCILIATION_REQUIRED
  });
}

function verifyStoredOriginal({
  record,
  expectedRevision,
  input,
  storedBytes,
  trustedStorageKey
}) {

  requireRevision(record, expectedRevision);

  // Recheck authorization before committing verification.

  const reservation =
    reserveUpload(input, record);

  if (
    record.status !== STATUS.UPLOADING &&
    record.status !== STATUS.RECONCILIATION_REQUIRED
  ) {
    fail("UPLOAD_VERIFICATION_NOT_ALLOWED");
  }

  if (
    trustedStorageKey !==
      reservation.record.storageKey
  ) {
    fail("STORED_DOCUMENT_KEY_MISMATCH");
  }

  // storedBytes must originate from authenticated
  // private storage, never client completion metadata.

  const confirmation =
    integrity.verifyOriginalBytes(
      storedBytes,
      input.metadata,
      input.policy
    );

  return advance(record, {
    status: STATUS.VERIFIED,
    verifiedSize: confirmation.size,
    verifiedSha256: confirmation.sha256
  });
}

function resetMissingObject({
  record,
  expectedRevision,
  input,
  storageObservation
}) {

  requireRevision(record, expectedRevision);

  reserveUpload(input, record);

  if (
    record.status !==
      STATUS.RECONCILIATION_REQUIRED
  ) {
    fail("UPLOAD_RESET_NOT_ALLOWED");
  }

  // Trusted server storage observation only.
  // Network failure is not proof of object absence.
  // The storage adapter must additionally guarantee
  // no previous upload is still able to complete.

  if (
    !storageObservation ||
    storageObservation.storageKey !==
      record.storageKey ||
    storageObservation.state !== "ABSENT" ||
    storageObservation.previousAttemptFenced !== true
  ) {
    fail("UPLOAD_ABSENCE_NOT_CONFIRMED");
  }

  return advance(record, {
    status: STATUS.PENDING
  });
}

function canLinkToDraft(record) {

  return Boolean(
    record &&
    record.status === STATUS.VERIFIED &&
    record.verifiedSize === record.size &&
    record.verifiedSha256 === record.sha256
  );
}

module.exports = Object.freeze({
  STATUS,
  fingerprint,
  reserveUpload,
  claimUpload,
  markReconciliation,
  verifyStoredOriginal,
  resetMissingObject,
  canLinkToDraft
});