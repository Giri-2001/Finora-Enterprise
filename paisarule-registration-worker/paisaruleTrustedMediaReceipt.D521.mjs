const DOMAIN = "PAISARULE_MEDIA_RECEIPT_V1";

const SHA = /^[a-f0-9]{64}$/;

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const MAX_AGE_MS = 60000;

const MAX_FUTURE_MS = 5000;

const MAX_OBJECT_BYTES = 5 * 1024 ** 4;

const MAX_PART_BYTES = 5 * 1024 ** 3;

function uuid(value) {

    if (
        typeof value !== "string" ||
        !UUID.test(value)
    ) {

        throw Error("INVALID_RECEIPT_UUID");
    }

    return value;
}

function hash(value) {

    if (
        typeof value !== "string" ||
        !SHA.test(value)
    ) {

        throw Error("INVALID_RECEIPT_SHA256");
    }

    return value;
}

function integer(value,min,max) {

    if (
        !Number.isSafeInteger(value) ||
        value < min ||
        value > max
    ) {

        throw Error("INVALID_RECEIPT_INTEGER");
    }

    return value;
}

function bounded(value,max) {

    if (
        typeof value !== "string" ||
        !value.length ||
        value.length > max ||
        /[\r\n\0]/.test(value)
    ) {

        throw Error("INVALID_RECEIPT_STRING");
    }

    return value;
}

function hexBytes(value) {

    hash(value);

    return Uint8Array.from(

        value.match(/../g),

        part => parseInt(part,16)

    );
}

function toHex(bytes) {

    return Array.from(

        new Uint8Array(bytes),

        value => value.toString(16)
            .padStart(2,"0")

    ).join("");
}

function normalizeIdentity(scope,upload) {

    if (!scope || scope.role !== "OWNER") {

        throw Error("VERIFIED_OWNER_REQUIRED");
    }

    const ownerId = uuid(scope.ownerId);

    const businessId = uuid(scope.businessId);

    const branchId = uuid(scope.branchId);

    const mediaId = uuid(upload.media_id);

    const draftId = uuid(upload.draft_id);

    const objectKey =

        `customers/${ownerId}/${businessId}/` +

        `${branchId}/${mediaId}/original`;

    if (

        upload.owner_id !== ownerId ||

        upload.business_id !== businessId ||

        upload.branch_id !== branchId ||

        upload.object_key !== objectKey

    ) {

        throw Error("MEDIA_RECEIPT_SCOPE_MISMATCH");
    }

    return [

        ownerId,

        businessId,

        branchId,

        draftId,

        mediaId,

        objectKey,

        integer(
            Number(upload.original_bytes),
            1,
            MAX_OBJECT_BYTES
        ),

        hash(upload.original_sha256)

    ];
}

function receiptFields(kind,upload,receipt) {

    if (!receipt || typeof receipt !== "object") {

        throw Error("MEDIA_RECEIPT_REQUIRED");
    }

    switch(kind) {

        case "NATIVE_UPLOAD": {

            if (
                !["CREATED","UPLOADING"]
                    .includes(upload.status)
            ) {

                throw Error("INVALID_NATIVE_STATE");
            }

            const uploadId = bounded(

                receipt.uploadId,4096

            );

            if (

                upload.native_upload_id &&

                upload.native_upload_id !== uploadId

            ) {

                throw Error("NATIVE_UPLOAD_ID_CONFLICT");
            }

            return [uploadId];
        }

        case "PART": {

            if (upload.status !== "UPLOADING") {

                throw Error("INVALID_PART_STATE");
            }

            return [

                bounded(
                    upload.native_upload_id,
                    4096
                ),

                integer(
                    receipt.partNumber,
                    1,
                    10000
                ),

                integer(
                    receipt.bytes,
                    1,
                    MAX_PART_BYTES
                ),

                hash(receipt.sha256),

                bounded(receipt.etag,512)

            ];
        }

        case "ORIGINAL": {

            if (
                !["COMPLETING","VERIFIED"]
                    .includes(upload.status)
            ) {

                throw Error("INVALID_ORIGINAL_STATE");
            }

            if (

                receipt.objectKey !== upload.object_key ||

                receipt.storedBytes !==
                    Number(upload.original_bytes) ||

                receipt.storedSha256 !==
                    upload.original_sha256

            ) {

                throw Error("ORIGINAL_RECEIPT_MISMATCH");
            }

            return [

                bounded(
                    upload.native_upload_id,
                    4096
                ),

                receipt.objectKey,

                integer(
                    receipt.storedBytes,
                    1,
                    MAX_OBJECT_BYTES
                ),

                hash(receipt.storedSha256)

            ];
        }

        default:

            throw Error("INVALID_MEDIA_RECEIPT_KIND");
    }
}

function canonical(
    kind,
    scope,
    upload,
    receipt,
    issuedAt
) {

    return new TextEncoder().encode(

        JSON.stringify([

            DOMAIN,

            kind,

            issuedAt,

            normalizeIdentity(scope,upload),

            receiptFields(kind,upload,receipt)

        ])
    );
}

export function createTrustedMediaReceipt({

    secretHex,

    now = () => Date.now(),

    cryptoProvider = globalThis.crypto

}) {

    const keyBytes = hexBytes(secretHex);

    if (!cryptoProvider?.subtle) {

        throw Error("WEB_CRYPTO_REQUIRED");
    }

    const keyPromise =

        cryptoProvider.subtle.importKey(

            "raw",

            keyBytes,

            {
                name:"HMAC",
                hash:"SHA-256"
            },

            false,

            ["sign","verify"]

        );

    // INTERNAL TRUSTED STORAGE USE ONLY.
    // Never expose this signer as a browser endpoint.
    async function sign(kind,scope,upload,receipt) {

        const issuedAt = integer(

            now(),1,Number.MAX_SAFE_INTEGER

        );

        const key = await keyPromise;

        const signature = await cryptoProvider.subtle.sign(

            "HMAC",

            key,

            canonical(

                kind,scope,upload,receipt,issuedAt

            )

        );

        return Object.freeze({

            ...receipt,

            kind,

            issuedAt,

            signature:toHex(signature)

        });
    }

    async function verify(kind,scope,upload,receipt) {

        try {

            if (

                !receipt ||

                receipt.kind !== kind

            ) {

                return false;
            }

            const issuedAt = integer(

                receipt.issuedAt,

                1,

                Number.MAX_SAFE_INTEGER

            );

            const age = now() - issuedAt;

            if (

                age > MAX_AGE_MS ||

                age < -MAX_FUTURE_MS

            ) {

                return false;
            }

            const key = await keyPromise;

            return await cryptoProvider.subtle.verify(

                "HMAC",

                key,

                hexBytes(receipt.signature),

                canonical(

                    kind,scope,upload,receipt,issuedAt

                )

            );

        } catch {

            return false;
        }
    }

    return Object.freeze({

        sign,

        verify,

        verifyNativeUploadReceipt:

            ({scope,upload,receipt}) => verify(

                "NATIVE_UPLOAD",

                scope,upload,receipt

            ),

        verifyStoragePartReceipt:

            ({scope,upload,receipt}) => verify(

                "PART",

                scope,upload,receipt

            ),

        verifyOriginalContentReceipt:

            ({scope,upload,receipt}) => verify(

                "ORIGINAL",

                scope,upload,receipt

            )

    });
}