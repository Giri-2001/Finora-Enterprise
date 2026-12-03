import {
    createTrustedMediaReceipt
} from "./paisaruleTrustedMediaReceipt.D521.mjs";

import {
    buildMediaObjectKey
} from "./paisaruleNativeMediaStorage.D521.mjs";

const SHA=/^[a-f0-9]{64}$/;

const MAX_OBJECT=5*1024**4;

function toHex(bytes) {

    return Array.from(
        new Uint8Array(bytes),
        n=>n.toString(16).padStart(2,"0")
    ).join("");
}

function identity(scope,upload) {

    if (
        !scope ||
        scope.role!=="OWNER" ||
        !upload ||
        !["COMPLETING","VERIFIED"]
            .includes(upload.status)
    ) {

        throw Error("INVALID_COMPLETION_CONTEXT");
    }

    const key=buildMediaObjectKey(
        scope,upload.media_id
    );

    const bytes=Number(upload.original_bytes);

    const partBytes=Number(upload.part_bytes);

    const partCount=Number(upload.part_count);

    if (
        upload.owner_id!==scope.ownerId ||
        upload.business_id!==scope.businessId ||
        upload.branch_id!==scope.branchId ||
        upload.object_key!==key ||
        !Number.isSafeInteger(bytes) ||
        bytes<1 ||
        bytes>MAX_OBJECT ||
        !Number.isSafeInteger(partBytes) ||
        partBytes<5242880 ||
        partBytes>5368709120 ||
        !Number.isSafeInteger(partCount) ||
        partCount<1 ||
        partCount>10000 ||
        Math.ceil(bytes/partBytes)!==partCount ||
        typeof upload.original_sha256!=="string" ||
        !SHA.test(upload.original_sha256) ||
        typeof upload.native_upload_id!=="string" ||
        !upload.native_upload_id
    ) {

        throw Error("COMPLETION_IDENTITY_MISMATCH");
    }

    return Object.freeze({
        key,
        bytes,
        partBytes,
        partCount,
        sha256:upload.original_sha256,
        nativeUploadId:upload.native_upload_id
    });
}

function validateParts(parts,expected) {

    if (
        !Array.isArray(parts) ||
        parts.length!==expected.partCount
    ) {

        throw Error("COMPLETION_PARTS_INCOMPLETE");
    }

    let total=0;

    const result=parts.map((part,index)=>{

        const number=Number(part.part_number);

        const bytes=Number(part.part_bytes);

        const wanted=Math.min(
            expected.partBytes,
            expected.bytes-index*expected.partBytes
        );

        if (
            number!==index+1 ||
            bytes!==wanted ||
            typeof part.part_sha256!=="string" ||
            !SHA.test(part.part_sha256) ||
            typeof part.r2_etag!=="string" ||
            !part.r2_etag ||
            part.r2_etag.length>512
        ) {

            throw Error("COMPLETION_PART_INVALID");
        }

        total+=bytes;

        return {
            partNumber:number,
            etag:part.r2_etag
        };
    });

    if(total!==expected.bytes) {

        throw Error("COMPLETION_TOTAL_BYTES_MISMATCH");
    }

    return result;
}

function validateObject(object,expected) {

    if (
        !object ||
        object.key!==expected.key ||
        object.size!==expected.bytes ||
        typeof object.etag!=="string" ||
        !object.etag ||
        typeof object.version!=="string" ||
        !object.version
    ) {

        throw Error("STORED_ORIGINAL_IDENTITY_MISMATCH");
    }
}

export function createTrustedR2Completion({

    bucket,

    secretHex,

    cryptoProvider=globalThis.crypto,

    createDigestStream=()=>new cryptoProvider.DigestStream(
        "SHA-256"
    ),

    assertOperationAuthority

}) {

    if (
        !bucket ||
        typeof bucket.head!=="function" ||
        typeof bucket.get!=="function" ||
        typeof bucket.resumeMultipartUpload!=="function" ||
        typeof assertOperationAuthority!=="function"
    ) {

        throw Error("TRUSTED_COMPLETION_BINDINGS_REQUIRED");
    }

    const signer=createTrustedMediaReceipt({
        secretHex,
        cryptoProvider
    });

    async function checkAuthority(context) {

        if (
            await assertOperationAuthority(context)!==true
        ) {

            throw Error("MEDIA_OPERATION_AUTHORITY_DENIED");
        }
    }

    async function verifyStream(
        expected,
        snapshot,
        signal
    ) {

        signal?.throwIfAborted();

        const object=await bucket.get(expected.key,{

            onlyIf:{
                etagMatches:snapshot.etag
            }
        });

        validateObject(object,expected);

        if (
            object.version!==snapshot.version ||
            object.etag!==snapshot.etag ||
            !object.body ||
            typeof object.body.pipeTo!=="function"
        ) {

            throw Error("ORIGINAL_OBJECT_VERSION_CHANGED");
        }

        const digest=createDigestStream();

        if(!digest || !digest.digest) {

            throw Error("STREAMING_DIGEST_REQUIRED");
        }

        const digestPromise=Promise.resolve(digest.digest);

        digestPromise.catch(()=>{});

        let bytes=0;

        const counter=new TransformStream({

            transform(chunk,controller) {

                if(!(chunk instanceof Uint8Array)) {

                    throw Error("INVALID_ORIGINAL_BINARY");
                }

                bytes+=chunk.byteLength;

                if(bytes>expected.bytes) {

                    throw Error("ORIGINAL_BYTES_EXCEEDED");
                }

                controller.enqueue(chunk);
            }
        });

        await object.body
            .pipeThrough(counter)
            .pipeTo(digest,{signal});

        const checksum=toHex(
            await digestPromise
        );

        if(bytes!==expected.bytes) {

            throw Error("ORIGINAL_BYTES_MISMATCH");
        }

        if(checksum!==expected.sha256) {

            throw Error("ORIGINAL_SHA256_MISMATCH");
        }

        const finalHead=await bucket.head(expected.key);

        validateObject(finalHead,expected);

        if (
            finalHead.version!==snapshot.version ||
            finalHead.etag!==snapshot.etag
        ) {

            throw Error("ORIGINAL_OBJECT_VERSION_CHANGED");
        }

        return {
            objectKey:expected.key,
            storedBytes:bytes,
            storedSha256:checksum
        };
    }

    // INTERNAL SERVICE ONLY.
    // Upload and parts must come from the authenticated
    // durable journal, not directly from a browser.

    async function completeOriginal({

        scope,

        upload,

        parts,

        operationAuthority,

        signal

    }) {

        const expected=identity(scope,upload);

        const confirmedParts=validateParts(
            parts,expected
        );

        const context={
            scope,
            upload,
            operationAuthority
        };

        signal?.throwIfAborted();

        await checkAuthority(context);

        let object=await bucket.head(expected.key);

        let recovered=Boolean(object);

        if(!object) {

            if(upload.status==="VERIFIED") {

                throw Error("VERIFIED_ORIGINAL_MISSING");
            }

            const native=bucket.resumeMultipartUpload(
                expected.key,
                expected.nativeUploadId
            );

            if (
                !native ||
                native.key!==expected.key ||
                native.uploadId!==expected.nativeUploadId
            ) {

                throw Error("NATIVE_COMPLETION_IDENTITY_MISMATCH");
            }

            await checkAuthority(context);

            try {

                object=await native.complete(
                    confirmedParts
                );

            } catch(error) {

                // Completion may have succeeded before
                // the response was lost.

                object=await bucket.head(expected.key);

                if(!object) {

                    throw error;
                }

                recovered=true;
            }
        }

        validateObject(object,expected);

        const verified=await verifyStream(
            expected,
            object,
            signal
        );

        signal?.throwIfAborted();

        await checkAuthority(context);

        const receipt=await signer.sign(
            "ORIGINAL",
            scope,
            upload,
            verified
        );

        return Object.freeze({

            storageCompleted:true,

            contentVerified:true,

            recovered,

            objectVersion:object.version,

            receipt,

            // Railway must durably commit VERIFIED
            // before Customer Save can proceed.

            readyForCustomerCommit:false

        });
    }

    return Object.freeze({
        completeOriginal
    });
}