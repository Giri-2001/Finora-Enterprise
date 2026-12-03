// PAISARULE D521 R98-R7-C
// Native R2 storage primitives.
// Internal server-side module only.
// NOT a public HTTP endpoint.
//
// Caller MUST verify authenticated tenant scope,
// upload ownership, immutable file identity,
// part journal and upload state before invocation.

const MIN_PART_BYTES = 5 * 1024 * 1024;
const MAX_PART_BYTES = 5 * 1024 * 1024 * 1024;
const MAX_PARTS = 10000;
const MAX_OBJECT_BYTES = 5 * 1024 ** 4;

function uuid(value) {

    if (
        typeof value !== "string" ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)
    ) {
        throw new Error("INVALID_MEDIA_SCOPE");
    }

    return value.toLowerCase();
}

export function buildMediaObjectKey(
    verifiedScope,
    mediaId
) {

    const owner = uuid(
        verifiedScope.ownerId
    );

    const business = uuid(
        verifiedScope.businessId
    );

    const branch = uuid(
        verifiedScope.branchId
    );

    return [
        "customers",
        owner,
        business,
        branch,
        uuid(mediaId),
        "original"
    ].join("/");
}

function validatePlan(totalBytes, partBytes) {

    if (
        !Number.isSafeInteger(totalBytes) ||
        totalBytes <= 0 ||
        totalBytes > MAX_OBJECT_BYTES
    ) {
        throw new Error("INVALID_MEDIA_OBJECT_SIZE");
    }

    if (
        !Number.isSafeInteger(partBytes) ||
        partBytes < MIN_PART_BYTES ||
        partBytes > MAX_PART_BYTES
    ) {
        throw new Error("INVALID_MEDIA_PART_SIZE");
    }

    const partCount = Math.ceil(
        totalBytes / partBytes
    );

    if (partCount > MAX_PARTS) {
        throw new Error("MEDIA_PART_COUNT_EXCEEDED");
    }

    return partCount;
}

export async function startNativeMediaUpload(
    bucket,
    verifiedScope,
    mediaId,
    totalBytes,
    partBytes = MIN_PART_BYTES
) {

    const partCount = validatePlan(
        totalBytes,
        partBytes
    );

    const key = buildMediaObjectKey(
        verifiedScope,
        mediaId
    );

    const upload =
        await bucket.createMultipartUpload(
            key,
            {
                httpMetadata: {
                    contentType:
                        "application/octet-stream"
                }
            }
        );

    return Object.freeze({
        key,
        uploadId: upload.uploadId,
        totalBytes,
        partBytes,
        partCount
    });
}

function validateSession(
    verifiedScope,
    mediaId,
    session
) {

    const key = buildMediaObjectKey(
        verifiedScope,
        mediaId
    );

    if (
        !session ||
        session.key !== key ||
        typeof session.uploadId !== "string" ||
        session.uploadId.length === 0
    ) {
        throw new Error("MEDIA_SESSION_SCOPE_MISMATCH");
    }

    const count = validatePlan(
        session.totalBytes,
        session.partBytes
    );

    if (session.partCount !== count) {
        throw new Error("MEDIA_SESSION_PLAN_MISMATCH");
    }

    return key;
}

export async function uploadNativeMediaPart(
    bucket,
    verifiedScope,
    mediaId,
    session,
    partNumber,
    binary
) {

    const key = validateSession(
        verifiedScope,
        mediaId,
        session
    );

    if (
        !Number.isSafeInteger(partNumber) ||
        partNumber < 1 ||
        partNumber > session.partCount
    ) {
        throw new Error("INVALID_MEDIA_PART_NUMBER");
    }

    const offset =
        (partNumber - 1) * session.partBytes;

    const expectedBytes = Math.min(
        session.partBytes,
        session.totalBytes - offset
    );

    const actualBytes =
        binary instanceof Blob
            ? binary.size
            : binary instanceof ArrayBuffer
                ? binary.byteLength
                : ArrayBuffer.isView(binary)
                    ? binary.byteLength
                    : -1;

    if (actualBytes !== expectedBytes) {
        throw new Error("MEDIA_PART_LENGTH_MISMATCH");
    }

    const upload =
        bucket.resumeMultipartUpload(
            key,
            session.uploadId
        );

    const part = await upload.uploadPart(
        partNumber,
        binary
    );

    if (
        part.partNumber !== partNumber ||
        typeof part.etag !== "string" ||
        part.etag.length === 0
    ) {
        throw new Error("INVALID_R2_PART_RECEIPT");
    }

    return Object.freeze({
        uploadId: session.uploadId,
        partNumber,
        etag: part.etag,
        bytes: expectedBytes
    });
}

export async function completeNativeMediaUpload(
    bucket,
    verifiedScope,
    mediaId,
    session,
    serverConfirmedParts
) {

    const key = validateSession(
        verifiedScope,
        mediaId,
        session
    );

    if (
        !Array.isArray(serverConfirmedParts) ||
        serverConfirmedParts.length !==
            session.partCount
    ) {
        throw new Error("MEDIA_PARTS_INCOMPLETE");
    }

    const parts = [
        ...serverConfirmedParts
    ].sort(
        (a,b) => a.partNumber - b.partNumber
    );

    for (let index = 0; index < parts.length; index++) {

        const part = parts[index];

        const expectedBytes = Math.min(
            session.partBytes,
            session.totalBytes -
                index * session.partBytes
        );

        if (
            part.uploadId !== session.uploadId ||
            part.partNumber !== index + 1 ||
            part.bytes !== expectedBytes ||
            typeof part.etag !== "string" ||
            part.etag.length === 0
        ) {
            throw new Error(
                "INVALID_MEDIA_COMPLETION_JOURNAL"
            );
        }
    }

    const upload =
        bucket.resumeMultipartUpload(
            key,
            session.uploadId
        );

    const object = await upload.complete(
        parts.map(part => ({
            partNumber: part.partNumber,
            etag: part.etag
        }))
    );

    if (
        object.key !== key ||
        object.size !== session.totalBytes
    ) {
        throw new Error("FINAL_MEDIA_SIZE_MISMATCH");
    }

    // Completion does not prove original SHA256.
    // Separate integrity verification is mandatory.

    return Object.freeze({
        key,
        bytes: object.size,
        storageCompleted: true,
        originalSha256Verified: false,
        readyForCustomerCommit: false
    });
}