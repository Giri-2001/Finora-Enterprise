"use strict";

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const SHA256 =
    /^[a-f0-9]{64}$/;

function validUuid(value) {

    return typeof value === "string" &&
        UUID.test(value);
}

function bytes(value) {

    if (
        typeof value !== "string" &&
        typeof value !== "number" &&
        typeof value !== "bigint"
    ) {
        throw Error("INVALID_MEDIA_BYTE_LENGTH");
    }

    if (!/^[0-9]+$/.test(String(value))) {

        throw Error("INVALID_MEDIA_BYTE_LENGTH");
    }

    const n = BigInt(value);

    if (
        n < 1n ||
        n > 5497558138880n
    ) {
        throw Error("MEDIA_STORAGE_BOUNDARY_INVALID");
    }

    return n;
}

function validateScope(scope) {

    if (
        scope?.role !== "OWNER" ||
        !validUuid(scope.ownerId) ||
        !validUuid(scope.businessId) ||
        !validUuid(scope.branchId)
    ) {
        throw Error("VERIFIED_MEDIA_SCOPE_REQUIRED");
    }
}

function buildObjectKey(scope,mediaId) {

    validateScope(scope);

    if (!validUuid(mediaId)) {
        throw Error("INVALID_MEDIA_ID");
    }

    return [

        "customers",

        scope.ownerId.toLowerCase(),

        scope.businessId.toLowerCase(),

        scope.branchId.toLowerCase(),

        mediaId.toLowerCase(),

        "original"

    ].join("/");
}

function validateVerifiedMediaRow({

    scope,

    draftId,

    mediaId,

    row

}) {

    validateScope(scope);

    if (
        !validUuid(draftId) ||
        !validUuid(mediaId) ||
        !row
    ) {
        throw Error("VERIFIED_MEDIA_NOT_FOUND");
    }

    if (
        row.owner_id !== scope.ownerId ||
        row.business_id !== scope.businessId ||
        row.branch_id !== scope.branchId ||
        row.draft_id !== draftId ||
        row.media_id !== mediaId
    ) {

        throw Error("MEDIA_SCOPE_OR_DRAFT_MISMATCH");
    }

    if (
        row.status !== "VERIFIED"
    ) {

        throw Error("ORIGINAL_MEDIA_NOT_VERIFIED");
    }

    if (
        typeof row.original_sha256 !== "string" ||
        typeof row.stored_sha256 !== "string" ||
        !SHA256.test(row.original_sha256) ||
        !SHA256.test(row.stored_sha256) ||
        row.original_sha256 !== row.stored_sha256
    ) {

        throw Error("ORIGINAL_MEDIA_CHECKSUM_MISMATCH");
    }

    const originalBytes =
        bytes(row.original_bytes);

    const storedBytes =
        bytes(row.stored_bytes);

    if (originalBytes !== storedBytes) {

        throw Error("ORIGINAL_MEDIA_SIZE_MISMATCH");
    }

    if (
        row.object_key !==
            buildObjectKey(scope,mediaId)
    ) {

        throw Error("ORIGINAL_MEDIA_OBJECT_KEY_MISMATCH");
    }

    if (
        !(row.verified_at instanceof Date) ||
        !Number.isFinite(
            row.verified_at.getTime()
        )
    ) {

        throw Error("MEDIA_VERIFICATION_TIME_INVALID");
    }

    return Object.freeze({

        mediaId,

        draftId,

        ownerId:scope.ownerId,

        businessId:scope.businessId,

        branchId:scope.branchId,

        status:"VERIFIED",

        originalBytesPreserved:true,

        sha256Verified:true,

        originalBytes:Number(originalBytes),

        sha256:row.original_sha256,

        objectKey:row.object_key

    });
}

async function resolveVerifiedCustomerMedia({

    client,

    scope,

    draftId,

    draft

} = {}) {

    validateScope(scope);

    if (
        !client ||
        typeof client.query !== "function" ||
        !validUuid(draftId) ||
        !draft ||
        typeof draft !== "object" ||
        Array.isArray(draft)
    ) {

        throw Error("MEDIA_RESOLVER_DEPENDENCIES_REQUIRED");
    }

    if (
        draft.photoMediaId === undefined ||
        draft.photoMediaId === ""
    ) {

        return null;
    }

    const mediaId = draft.photoMediaId;

    if (!validUuid(mediaId)) {

        throw Error("INVALID_CUSTOMER_MEDIA_REFERENCE");
    }

    const result = await client.query(`

        SELECT

            owner_id,

            business_id,

            branch_id,

            draft_id,

            media_id,

            status,

            original_bytes,

            original_sha256,

            stored_bytes,

            stored_sha256,

            object_key,

            verified_at

        FROM public.paisarule_customer_media_uploads

        WHERE owner_id=$1::uuid

          AND business_id=$2::uuid

          AND branch_id=$3::uuid

          AND draft_id=$4::uuid

          AND media_id=$5::uuid

    `,[

        scope.ownerId,

        scope.businessId,

        scope.branchId,

        draftId,

        mediaId

    ]);

    if (result.rowCount !== 1) {

        throw Error("VERIFIED_MEDIA_NOT_FOUND");
    }

    return validateVerifiedMediaRow({

        scope,

        draftId,

        mediaId,

        row:result.rows[0]

    });
}

module.exports = Object.freeze({

    buildObjectKey,

    validateVerifiedMediaRow,

    resolveVerifiedCustomerMedia

});