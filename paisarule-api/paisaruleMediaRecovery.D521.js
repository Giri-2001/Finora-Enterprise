"use strict";

const {randomUUID}=require("node:crypto");

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const SHA=/^[a-f0-9]{64}$/;

function classifyMediaRecovery({

    scope,

    upload,

    parts,

    dispatches

}) {

    if(

        !scope ||

        scope.role!=="OWNER" ||

        !upload ||

        upload.owner_id!==scope.ownerId ||

        upload.business_id!==scope.businessId ||

        upload.branch_id!==scope.branchId ||

        !UUID.test(upload.media_id || "") ||

        !UUID.test(upload.draft_id || "") ||

        !Array.isArray(parts) ||

        !Array.isArray(dispatches)

    ) {

        throw Error("VERIFIED_RECOVERY_CONTEXT_REQUIRED");
    }

    const expectedKey=

        `customers/${scope.ownerId}/${scope.businessId}/`+

        `${scope.branchId}/${upload.media_id}/original`;

    if(upload.object_key!==expectedKey) {

        throw Error("RECOVERY_OBJECT_SCOPE_MISMATCH");
    }

    const bytes=Number(upload.original_bytes);

    const partBytes=Number(upload.part_bytes);

    const partCount=Number(upload.part_count);

    if(

        !Number.isSafeInteger(bytes) ||

        bytes<1 ||

        bytes>5*1024**4 ||

        !Number.isSafeInteger(partBytes) ||

        partBytes<5242880 ||

        partBytes>5368709120 ||

        !Number.isSafeInteger(partCount) ||

        partCount<1 ||

        partCount>10000 ||

        Math.ceil(bytes/partBytes)!==partCount ||

        !SHA.test(upload.original_sha256 || "")

    ) {

        throw Error("INVALID_RECOVERY_MEDIA_IDENTITY");
    }

    const dispatched=new Set();

    for(const row of dispatches) {

        const number=Number(row.operation_number);

        if(

            !Number.isSafeInteger(number) ||

            number<0 ||

            number>partCount ||

            dispatched.has(number)

        ) {

            throw Error("INVALID_DURABLE_DISPATCH_STATE");
        }

        dispatched.add(number);
    }

    const confirmed=new Set();

    for(const part of parts) {

        const number=Number(part.part_number);

        const wanted=Math.min(

            partBytes,

            bytes-(number-1)*partBytes

        );

        if(

            !Number.isSafeInteger(number) ||

            number<1 ||

            number>partCount ||

            confirmed.has(number) ||

            Number(part.part_bytes)!==wanted ||

            !SHA.test(part.part_sha256 || "") ||

            typeof part.r2_etag!=="string" ||

            !part.r2_etag

        ) {

            throw Error("INVALID_CONFIRMED_PART_STATE");
        }

        if(!dispatched.has(number)) {

            throw Error("CONFIRMED_PART_DISPATCH_MISSING");
        }

        confirmed.add(number);
    }

    const missing=[];

    const uncertain=[];

    for(let number=1;number<=partCount;number++) {

        if(!confirmed.has(number)) {

            missing.push(number);

            if(dispatched.has(number)) {

                uncertain.push(number);
            }
        }
    }

    function result(action,extra={}) {

        return Object.freeze({

            mediaId:upload.media_id,

            draftId:upload.draft_id,

            action,

            confirmedParts:Object.freeze(

                [...confirmed].sort((a,b)=>a-b)

            ),

            missingParts:Object.freeze(missing),

            uncertainParts:Object.freeze(uncertain),

            readyForCustomerCommit:false,

            ...extra

        });
    }

    switch(upload.status) {

        case "CREATED":

            if(

                upload.native_upload_id!==null ||

                confirmed.size!==0 ||

                dispatched.size>(dispatched.has(0)?1:0)

            ) {

                throw Error("INVALID_NATIVE_RECOVERY_STATE");
            }

            if(dispatched.has(0)) {

                return result("REPLACEMENT_REQUIRED",{

                    reason:"NATIVE_RESULT_UNKNOWN"

                });
            }

            return result("START_NATIVE");

        case "UPLOADING":

            if(

                !upload.native_upload_id ||

                !dispatched.has(0)

            ) {

                throw Error("NATIVE_DISPATCH_IDENTITY_MISSING");
            }

            if(uncertain.length>0) {

                return result("REPLACEMENT_REQUIRED",{

                    reason:"PART_RESULT_UNKNOWN"

                });
            }

            return result(

                missing.length===0 ?

                    "COMPLETE_ORIGINAL" :

                    "RESUME_MISSING_PARTS"

            );

        case "COMPLETING":

            if(

                missing.length!==0 ||

                !upload.native_upload_id ||

                !dispatched.has(0)

            ) {

                throw Error("INCOMPLETE_COMPLETION_JOURNAL");
            }

            return result("RECOVER_COMPLETION");

        case "VERIFIED":

            if(

                missing.length!==0 ||

                !upload.native_upload_id ||

                !dispatched.has(0) ||

                Number(upload.stored_bytes)!==bytes ||

                upload.stored_sha256!==

                    upload.original_sha256 ||

                !upload.verified_at

            ) {

                throw Error("VERIFIED_MEDIA_INCONSISTENT");
            }

            return result("READY",{

                readyForCustomerCommit:true

            });

        case "ABORTED":

            return result("ABORTED");

        default:

            throw Error("UNKNOWN_MEDIA_RECOVERY_STATE");
    }
}

function prepareReplacementPlan(context,original) {

    const recovery=classifyMediaRecovery(context);

    if(recovery.action!=="REPLACEMENT_REQUIRED") {

        throw Error("MEDIA_REPLACEMENT_NOT_REQUIRED");
    }

    const upload=context.upload;

    if(

        !original ||

        original.originalBytes!==

            Number(upload.original_bytes) ||

        original.originalSha256!==

            upload.original_sha256

    ) {

        throw Error("REPLACEMENT_ORIGINAL_IDENTITY_MISMATCH");
    }

    return Object.freeze({

        previousMediaId:upload.media_id,

        mediaId:randomUUID(),

        draftId:upload.draft_id,

        originalBytes:Number(upload.original_bytes),

        originalSha256:upload.original_sha256,

        partBytes:Number(upload.part_bytes),

        requiresAtomicDraftReplacement:true,

        requiresOldMediaRetirement:true,

        committed:false

    });
}

module.exports=Object.freeze({

    classifyMediaRecovery,

    prepareReplacementPlan

});