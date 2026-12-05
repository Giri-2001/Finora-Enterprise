"use strict";

const integrity = require(
  "./paisaruleLoanDocumentIntegrity.D521.js"
);

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const WRITE = new Set([
  "UPLOAD",
  "RENAME",
  "DELETE"
]);

const READ = new Set([
  "PREVIEW",
  "DOWNLOAD"
]);

function fail(code) {
  const error = Error(code);
  error.code = code;
  throw error;
}

function validId(value) {

  return typeof value === "string" &&
    UUID.test(value);
}

function requireId(value) {

  if (!validId(value)) {
    fail("INVALID_DOCUMENT_IDENTITY");
  }

  return value;
}

function validTextId(value) {

  try {
    integrity.validateTextIdentity(value);
    return true;
  } catch {
    return false;
  }
}

function sameScope(scope, record) {

  return Boolean(
    scope &&
    record &&
    scope.ownerId === record.ownerId &&
    scope.businessId === record.businessId &&
    scope.branchId === record.branchId
  );
}

function verifyAuthority(
  authority,
  operation
) {

  // Internal trusted server input only.
  // Never use HTTP request body as authority.

  if (
    !READ.has(operation) &&
    !WRITE.has(operation)
  ) {
    fail("DOCUMENT_OPERATION_NOT_ALLOWED");
  }

  if (
    !authority ||
    authority.releaseApproved !== true
  ) {
    fail("DOCUMENT_CLOUD_NOT_RELEASED");
  }

  if (authority.authenticated !== true) {
    fail("DOCUMENT_SESSION_REQUIRED");
  }

  if (
    authority.sessionActive !== true ||
    authority.authorized !== true
  ) {
    fail("DOCUMENT_ACCESS_DENIED");
  }

  if (
    WRITE.has(operation) &&
    authority.writeAllowed !== true
  ) {
    fail("DOCUMENT_WRITE_NOT_ALLOWED");
  }

  return integrity.validateVerifiedScope(
    authority.scope
  );
}

function authorizeUpload({
  authority,
  metadata,
  draft,
  customer,
  policy
}) {

  const scope = verifyAuthority(
    authority, "UPLOAD"
  );

  const normalized =
    integrity.validateMetadata(
      metadata, policy
    );

  // Draft and customer records must be fetched
  // inside trusted server authority.
  // Never accept these records from the client.

  if (
    !sameScope(scope, draft) ||
    draft.draftId !== normalized.draftId ||
    draft.status !== "UNFINISHED"
  ) {
    fail("DOCUMENT_DRAFT_NOT_AVAILABLE");
  }

  if (
    !sameScope(scope, customer) ||
    customer.customerId !== normalized.customerId ||
    customer.active !== true
  ) {
    fail("DOCUMENT_CUSTOMER_NOT_AVAILABLE");
  }

  if (
    draft.customerId !==
    normalized.customerId
  ) {
    fail("DOCUMENT_DRAFT_CUSTOMER_MISMATCH");
  }

  const storageKey =
    integrity.createPrivateStorageIdentity(
      scope, normalized, policy
    );

  return Object.freeze({
    scope,
    metadata: normalized,
    storageKey
  });
}

function authorizeExistingDocument({
  authority,
  operation,
  documentId,
  record,
  parent
}) {

  const scope = verifyAuthority(
    authority, operation
  );

  integrity.validateTextIdentity(documentId);

  if (
    !READ.has(operation) &&
    operation !== "RENAME" &&
    operation !== "DELETE"
  ) {
    fail("DOCUMENT_OPERATION_NOT_ALLOWED");
  }

  if (
    !sameScope(scope, record) ||
    record.documentId !== documentId ||
    !validId(record.mediaId) ||
    !validTextId(record.customerId) ||
    !validId(record.draftId) ||
    record.status !== "VERIFIED"
  ) {
    fail("DOCUMENT_NOT_AVAILABLE");
  }

  if (
    !sameScope(scope, parent) ||
    parent.customerId !== record.customerId
  ) {
    fail("DOCUMENT_PARENT_NOT_AVAILABLE");
  }

  if (record.loanId != null) {

    if (
      !validTextId(record.loanId) ||
      parent.kind !== "LOAN" ||
      parent.loanId !== record.loanId ||
      parent.sourceDraftId !== record.draftId ||
      parent.accessAllowed !== true
    ) {
      fail("DOCUMENT_PARENT_NOT_AVAILABLE");
    }

    // Finalized loan document mutation is not
    // implemented by this candidate.

    if (WRITE.has(operation)) {
      fail("FINAL_LOAN_DOCUMENT_IMMUTABLE");
    }

  } else {

    if (
      parent.kind !== "DRAFT" ||
      parent.draftId !== record.draftId ||
      parent.status !== "UNFINISHED"
    ) {
      fail("DOCUMENT_PARENT_NOT_AVAILABLE");
    }
  }

  const expectedKey = [
    "loans",
    scope.ownerId,
    scope.businessId,
    scope.branchId,
    record.mediaId,
    "original"
  ].join("/");

  if (record.storageKey !== expectedKey) {
    fail("DOCUMENT_STORAGE_IDENTITY_MISMATCH");
  }

  return Object.freeze({
    scope,
    documentId,
    operation,
    storageKey: expectedKey
  });
}

function prepareVerifiedUpload({
  authority,
  metadata,
  draft,
  customer,
  policy,
  bytes
}) {

  const decision = authorizeUpload({
    authority,
    metadata,
    draft,
    customer,
    policy
  });

  // Snapshot original bytes in memory.
  // No compression, resizing or conversion.

  if (!Buffer.isBuffer(bytes)) {
    fail("ORIGINAL_DOCUMENT_BYTES_REQUIRED");
  }

  if (bytes.length !== decision.metadata.size) {
    fail("DOCUMENT_SIZE_MISMATCH");
  }

  const original = Buffer.from(bytes);

  const confirmation =
    integrity.verifyOriginalBytes(
      original,
      decision.metadata,
      policy
    );

  return Object.freeze({
    decision,
    confirmation,
    originalBytes: original
  });
}

module.exports = Object.freeze({
  verifyAuthority,
  authorizeUpload,
  authorizeExistingDocument,
  prepareVerifiedUpload
});