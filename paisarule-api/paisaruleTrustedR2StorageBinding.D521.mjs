import {

    createTrustedMediaReceipt

} from "./paisaruleTrustedMediaReceipt.D521.mjs";

import {

    buildMediaObjectKey

} from "./paisaruleNativeMediaStorage.D521.mjs";

const SHA = /^[a-f0-9]{64}$/;

const MIN_PART = 5 * 1024 * 1024;

const MAX_PART = 5 * 1024 ** 3;

const MAX_OBJECT = 5 * 1024 ** 4;

function toHex(bytes) {

    return Array.from(

        new Uint8Array(bytes),

        value => value.toString(16)

            .padStart(2,"0")

    ).join("");
}

function requireIdentity(scope,upload) {

    if (

        !scope ||

        scope.role !== "OWNER" ||

        !upload

    ) {

        throw Error("VERIFIED_MEDIA_CONTEXT_REQUIRED");
    }

    const key = buildMediaObjectKey(

        scope,

        upload.media_id

    );

    const bytes = Number(upload.original_bytes);

    const partBytes = Number(upload.part_bytes);

    const partCount = Number(upload.part_count);

    if (

        upload.owner_id !== scope.ownerId ||

        upload.business_id !== scope.businessId ||

        upload.branch_id !== scope.branchId ||

        upload.object_key !== key ||

        !Number.isSafeInteger(bytes) ||

        bytes < 1 ||

        bytes > MAX_OBJECT ||

        !Number.isSafeInteger(partBytes) ||

        partBytes < MIN_PART ||

        partBytes > MAX_PART ||

        !Number.isSafeInteger(partCount) ||

        partCount < 1 ||

        partCount > 10000 ||

        Math.ceil(bytes/partBytes) !== partCount ||

        typeof upload.original_sha256 !== "string" ||

        !SHA.test(upload.original_sha256)

    ) {

        throw Error("MEDIA_STORAGE_IDENTITY_MISMATCH");
    }

    return {

        key,

        bytes,

        partBytes,

        partCount

    };
}

export function createTrustedR2StorageBinding({

    bucket,

    secretHex,

    cryptoProvider = globalThis.crypto,

    now = () => Date.now()

}) {

    if (

        !bucket ||

        typeof bucket.head !== "function" ||

        typeof bucket.createMultipartUpload !== "function" ||

        typeof bucket.resumeMultipartUpload !== "function"

    ) {

        throw Error("PRIVATE_R2_BUCKET_REQUIRED");
    }

    const receipts = createTrustedMediaReceipt({

        secretHex,

        cryptoProvider,

        now

    });

    // Internal service functions only.
    // The upload row must come from the authenticated
    // PostgreSQL Media Journal, never browser input.

    async function startNative(scope,upload) {

        const identity = requireIdentity(

            scope,upload

        );

        if (upload.status === "UPLOADING") {

            if (

                typeof upload.native_upload_id !== "string" ||

                !upload.native_upload_id

            ) {

                throw Error("EXISTING_NATIVE_ID_REQUIRED");
            }

            // Recovery of an already registered ID.
            // Do not start another multipart upload.

            return {

                replayed:true,

                receipt:await receipts.sign(

                    "NATIVE_UPLOAD",

                    scope,

                    upload,

                    {

                        uploadId:upload.native_upload_id

                    }

                )
            };
        }

        if (

            upload.status !== "CREATED" ||

            upload.native_upload_id !== null

        ) {

            throw Error("NATIVE_START_STATE_INVALID");
        }

        const existing = await bucket.head(

            identity.key

        );

        if (existing) {

            throw Error("ORIGINAL_OBJECT_ALREADY_EXISTS");
        }

        // The caller must hold a distributed media
        // operation lease before entering this function.

        const native = await bucket.createMultipartUpload(

            identity.key,

            {

                httpMetadata:{

                    contentType:"application/octet-stream"

                }

            }

        );

        if (

            !native ||

            native.key !== identity.key ||

            typeof native.uploadId !== "string" ||

            !native.uploadId

        ) {

            throw Error("INVALID_NATIVE_STORAGE_RESPONSE");
        }

        return {

            replayed:false,

            receipt:await receipts.sign(

                "NATIVE_UPLOAD",

                scope,

                upload,

                {

                    uploadId:native.uploadId

                }

            )

        };
    }

    async function storePart(
        scope,
        upload,
        partNumber,
        binary,
        expectedSha256
    ) {

        const identity = requireIdentity(

            scope,upload

        );

        if (

            upload.status !== "UPLOADING" ||

            typeof upload.native_upload_id !== "string" ||

            !upload.native_upload_id

        ) {

            throw Error("ACTIVE_NATIVE_UPLOAD_REQUIRED");
        }

        if (

            !Number.isSafeInteger(partNumber) ||

            partNumber < 1 ||

            partNumber > identity.partCount ||

            !(binary instanceof Uint8Array)

        ) {

            throw Error("INVALID_ORIGINAL_PART");
        }

        const expectedBytes = Math.min(

            identity.partBytes,

            identity.bytes -

                (partNumber-1)*identity.partBytes

        );

        if (binary.byteLength !== expectedBytes) {

            throw Error("ORIGINAL_PART_BYTES_MISMATCH");
        }

        if (

            typeof expectedSha256 !== "string" ||

            !SHA.test(expectedSha256)

        ) {

            throw Error("INVALID_PART_CHECKSUM");
        }

        // Preserve exact incoming bytes and prevent
        // mutation while hashing or uploading.

        const original = new Uint8Array(binary);

        const actualSha256 = toHex(

            await cryptoProvider.subtle.digest(

                "SHA-256",

                original

            )

        );

        if (actualSha256 !== expectedSha256) {

            throw Error("ORIGINAL_PART_SHA256_MISMATCH");
        }

        // Caller must serialize part operations and
        // check the durable journal before any overwrite.

        const native = bucket.resumeMultipartUpload(

            identity.key,

            upload.native_upload_id

        );

        if (

            !native ||

            native.key !== identity.key ||

            native.uploadId !== upload.native_upload_id

        ) {

            throw Error("NATIVE_STORAGE_IDENTITY_MISMATCH");
        }

        const result = await native.uploadPart(

            partNumber,

            original

        );

        if (

            !result ||

            result.partNumber !== partNumber ||

            typeof result.etag !== "string" ||

            !result.etag

        ) {

            throw Error("INVALID_STORAGE_PART_RESPONSE");
        }

        // Sign only AFTER successful R2 storage.

        return receipts.sign(

            "PART",

            scope,

            upload,

            {

                partNumber,

                bytes:original.byteLength,

                sha256:actualSha256,

                etag:result.etag

            }

        );
    }

    return Object.freeze({

        startNative,

        storePart

    });
}