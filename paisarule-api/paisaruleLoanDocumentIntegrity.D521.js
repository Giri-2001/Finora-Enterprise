"use strict";

const {
  createHash,
  timingSafeEqual
} = require("node:crypto");

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const CATEGORIES = Object.freeze([
  "loan",
  "bonds",
  "vehicle",
  "collateral"
]);

const MIME_EXTENSIONS = Object.freeze({
  "application/pdf": Object.freeze(["pdf"]),
  "image/jpeg": Object.freeze(["jpg", "jpeg"]),
  "image/png": Object.freeze(["png"]),
  "image/webp": Object.freeze(["webp"])
});

function fail(code) {
  const error = Error(code);
  error.code = code;
  throw error;
}

function uuid(value) {

  if (
    typeof value !== "string" ||
    !UUID.test(value)
  ) {
    fail("INVALID_DOCUMENT_IDENTITY");
  }

  return value;
}

function validateTextIdentity(value) {

  if (
    typeof value !== "string" ||
    !value.trim() ||
    [...value].length > 256 ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    fail("INVALID_DOCUMENT_IDENTITY");
  }

  return value;
}

function validateVerifiedScope(scope) {

  if (!scope || typeof scope !== "object") {
    fail("VERIFIED_DOCUMENT_SCOPE_REQUIRED");
  }

  // Caller must provide server-authenticated scope.
  // This function validates shape, not authentication.

  return Object.freeze({
    ownerId: uuid(scope.ownerId),
    businessId: uuid(scope.businessId),
    branchId: uuid(scope.branchId)
  });
}

function validateFilename(value) {

  if (
    typeof value !== "string" ||
    !value.trim() ||
    Buffer.byteLength(value, "utf8") > 255 ||
    /[\u0000-\u001f\u007f<>:"/\\|?*]/.test(value) ||
    /[. ]$/.test(value) ||
    /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i
      .test(value)
  ) {
    fail("INVALID_DOCUMENT_FILENAME");
  }

  return value;
}

function validateExtension(filename, mimeType) {

  const extension =
    filename.split(".").pop().toLowerCase();

  if (
    !filename.includes(".") ||
    !Object.hasOwn(MIME_EXTENSIONS, mimeType) ||
    !MIME_EXTENSIONS[mimeType].includes(extension)
  ) {
    fail("DOCUMENT_EXTENSION_MISMATCH");
  }
}

function validateMetadata(input, policy) {

  if (
    !policy ||
    !Number.isSafeInteger(policy.maxFileBytes) ||
    policy.maxFileBytes < 1
  ) {
    fail("DOCUMENT_SIZE_POLICY_REQUIRED");
  }

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    fail("DOCUMENT_METADATA_REQUIRED");
  }

  const fields = [
    "mediaId",
    "documentId",
    "requestId",
    "draftId",
    "customerId",
    "categoryId",
    "originalName",
    "name",
    "mimeType",
    "size",
    "sha256"
  ];

  const keys = Object.keys(input);

  if (
    keys.length !== fields.length ||
    !fields.every(
      key => Object.hasOwn(input, key)
    )
  ) {
    fail("INVALID_DOCUMENT_METADATA_FIELDS");
  }

  if (!CATEGORIES.includes(input.categoryId)) {
    fail("INVALID_DOCUMENT_CATEGORY");
  }

  if (
    !Number.isSafeInteger(input.size) ||
    input.size < 1 ||
    input.size > policy.maxFileBytes
  ) {
    fail("INVALID_DOCUMENT_SIZE");
  }

  if (
    typeof input.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(input.sha256)
  ) {
    fail("INVALID_DOCUMENT_SHA256");
  }

  const originalName =
    validateFilename(input.originalName);

  const name =
    validateFilename(input.name);

  validateExtension(
    originalName, input.mimeType
  );

  validateExtension(
    name, input.mimeType
  );

  return Object.freeze({
    mediaId: uuid(input.mediaId),
    documentId: validateTextIdentity(input.documentId),
    requestId: uuid(input.requestId),
    draftId: uuid(input.draftId),
    customerId: validateTextIdentity(input.customerId),
    categoryId: input.categoryId,
    originalName,
    name,
    mimeType: input.mimeType,
    size: input.size,
    sha256: input.sha256
  });
}

function sha256(bytes) {

  if (!Buffer.isBuffer(bytes)) {
    fail("ORIGINAL_DOCUMENT_BYTES_REQUIRED");
  }

  return createHash("sha256")
    .update(bytes)
    .digest("hex");
}

function matchesFileSignature(bytes, mimeType) {

    if (!Buffer.isBuffer(bytes)) {
        return false;
    }

    const starts = (signature, offset = 0) =>
        bytes.length >= offset + signature.length &&
        bytes.subarray(
            offset,
            offset + signature.length
        ).equals(signature);

    switch (mimeType) {

        case "application/pdf":
            return starts(
                Buffer.from("255044462d", "hex")
            );

        case "image/jpeg":
            return starts(
                Buffer.from("ffd8ff", "hex")
            );

        case "image/png":
            return starts(
                Buffer.from(
                    "89504e470d0a1a0a", "hex"
                )
            );

        case "image/webp":
            return starts(
                Buffer.from("52494646", "hex")
            ) && starts(
                Buffer.from("57454250", "hex"), 8
            );

        default:
            return false;
    }
}

function verifyOriginalBytes(
  bytes,
  input,
  policy
) {

  const metadata =
    validateMetadata(input, policy);

  if (!Buffer.isBuffer(bytes)) {
    fail("ORIGINAL_DOCUMENT_BYTES_REQUIRED");
  }

  if (bytes.length !== metadata.size) {
    fail("DOCUMENT_SIZE_MISMATCH");
  }

  if (
    !matchesFileSignature(
      bytes, metadata.mimeType
    )
  ) {
    fail("DOCUMENT_SIGNATURE_MISMATCH");
  }

  const actualHash = sha256(bytes);

  if (!timingSafeEqual(
    Buffer.from(actualHash, "hex"),
    Buffer.from(metadata.sha256, "hex")
  )) {
    fail("DOCUMENT_SHA256_MISMATCH");
  }

  return Object.freeze({
    verified: true,
    size: bytes.length,
    sha256: actualHash,
    mimeType: metadata.mimeType
  });
}

function createPrivateStorageIdentity(
  verifiedScope,
  input,
  policy
) {

  const scope =
    validateVerifiedScope(verifiedScope);

  const metadata =
    validateMetadata(input, policy);

  // Internal proposed key only.
  // Never expose a public object URL.
  // Never use the filename as the storage identity.

  return [
    "loans",
    scope.ownerId,
    scope.businessId,
    scope.branchId,
    metadata.mediaId,
    "original"
  ].join("/");
}

module.exports = Object.freeze({
  CATEGORIES,
  validateVerifiedScope,
  validateTextIdentity,
  validateMetadata,
  validateFilename,
  matchesFileSignature,
  sha256,
  verifyOriginalBytes,
  createPrivateStorageIdentity
});