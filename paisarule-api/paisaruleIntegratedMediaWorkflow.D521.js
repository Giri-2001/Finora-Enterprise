"use strict";

const {
    inspectDurablePart
}=require(
    "./paisaruleMediaOperationCoordinator.D521.js"
);

function createIntegratedMediaWorkflow({

    journal,

    operationLock,

    storage,

    completion,

    reserveIntent,

    reserveDispatch

}) {

    if(typeof reserveIntent!=="function") {

        throw Error("DURABLE_INTENT_TRANSACTION_REQUIRED");
    }

    if(typeof reserveDispatch!=="function") {

        throw Error("DURABLE_REMOTE_DISPATCH_REQUIRED");
    }

    async function dispatch(authority,context,number) {

        await context.assertActive();

        const result=await reserveDispatch(

            authority,

            context.mediaId,

            number

        );

        if(

            !result ||

            result.committed!==true ||

            result.mediaId!==context.mediaId ||

            result.operationNumber!==number

        ) {

            throw Error("REMOTE_DISPATCH_COMMIT_REQUIRED");
        }

        await context.assertActive();
    }

    const required=[

        [journal,[
            "createUpload",
            "readUpload",
            "bindNativeUpload",
            "confirmPart",
            "beginCompletion",
            "confirmVerifiedOriginal"
        ]],

        [operationLock,["run"]],

        [storage,["startNative","storePart"]],

        [completion,["completeOriginal"]]

    ];

    for(const [dependency,methods] of required) {

        if(
            !dependency ||
            methods.some(
                method=>typeof dependency[method]!=="function"
            )
        ) {

            throw Error("MEDIA_WORKFLOW_BINDINGS_REQUIRED");
        }
    }

    function publicStatus(snapshot) {

        const row=snapshot.upload;

        return Object.freeze({

            mediaId:row.media_id,

            draftId:row.draft_id,

            status:row.status,

            originalBytes:Number(row.original_bytes),

            originalSha256:row.original_sha256,

            partBytes:Number(row.part_bytes),

            partCount:Number(row.part_count),

            confirmedParts:snapshot.parts.map(part=>({

                partNumber:Number(part.part_number),

                bytes:Number(part.part_bytes),

                sha256:part.part_sha256

            })),

            readyForCustomerCommit:
                row.status==="VERIFIED" &&
                Number(row.stored_bytes)===
                    Number(row.original_bytes) &&
                row.stored_sha256===row.original_sha256 &&
                Boolean(row.verified_at)

        });
    }

    async function status(authority,mediaId) {

        return operationLock.run(

            authority,

            mediaId,

            async context=>{

                await context.assertActive();

                const snapshot=await journal.readUpload(

                    authority,context.mediaId

                );

                return publicStatus(snapshot);
            }
        );
    }

    async function start(authority,plan) {

        return operationLock.run(

            authority,

            plan.mediaId,

            async context=>{

                await context.assertActive();

                const upload=await journal.createUpload(

                    authority,plan

                );

                if(upload.status==="CREATED") {

                    await context.assertActive();

                    await dispatch(authority,context,0);

                    const started=await storage.startNative(

                        context.scope,upload

                    );

                    await context.assertActive();

                    await journal.bindNativeUpload(

                        authority,

                        context.mediaId,

                        started.receipt

                    );

                } else if(

                    ![
                        "UPLOADING",
                        "COMPLETING",
                        "VERIFIED"
                    ].includes(upload.status)

                ) {

                    throw Error("MEDIA_START_STATE_INVALID");
                }

                const snapshot=await journal.readUpload(

                    authority,context.mediaId

                );

                return publicStatus(snapshot);
            }
        );
    }

    async function uploadPart(

        authority,

        mediaId,

        partNumber,

        binary,

        sha256

    ) {

        if(!(binary instanceof Uint8Array)) {

            throw Error("ORIGINAL_BINARY_REQUIRED");
        }

        // Stable copy of this part only.
        // Never convert the original to Base64.

        const original=new Uint8Array(binary);

        return operationLock.run(

            authority,

            mediaId,

            async context=>{

                const snapshot=await journal.readUpload(

                    authority,context.mediaId

                );

                await context.assertActive();

                const decision=inspectDurablePart({

                    upload:snapshot.upload,

                    parts:snapshot.parts,

                    partNumber,

                    binary:original,

                    expectedSha256:sha256

                });

                if(
                    decision.action==="REUSE_CONFIRMED_PART"
                ) {

                    return {

                        confirmed:true,

                        partNumber,

                        replayed:true

                    };
                }

                await context.assertActive();

                const intent=await reserveIntent(

                    authority,

                    snapshot.upload,

                    {

                        partNumber,

                        bytes:decision.bytes,

                        sha256:decision.sha256

                    }

                );

                if(

                    !intent ||

                    intent.committed!==true ||

                    intent.mediaId!==context.mediaId ||

                    intent.partNumber!==partNumber ||

                    intent.bytes!==decision.bytes ||

                    intent.sha256!==decision.sha256 ||

                    intent.nativeUploadId!==
                        snapshot.upload.native_upload_id

                ) {

                    throw Error("DURABLE_PART_INTENT_COMMIT_REQUIRED");
                }

                await context.assertActive();

                await dispatch(authority,context,partNumber);

                const receipt=await storage.storePart(

                    context.scope,

                    snapshot.upload,

                    partNumber,

                    original,

                    sha256

                );

                await context.assertActive();

                const confirmed=await journal.confirmPart(

                    authority,

                    context.mediaId,

                    receipt

                );

                if(confirmed.confirmed!==true) {

                    throw Error("PART_COMMIT_NOT_CONFIRMED");
                }

                return {

                    confirmed:true,

                    partNumber,

                    replayed:false

                };
            }
        );
    }

    async function finish(authority,mediaId) {

        return operationLock.run(

            authority,

            mediaId,

            async context=>{

                await context.assertActive();

                let snapshot=await journal.readUpload(

                    authority,context.mediaId

                );

                if(snapshot.upload.status==="VERIFIED") {

                    const existing=publicStatus(snapshot);

                    if(!existing.readyForCustomerCommit) {

                        throw Error("VERIFIED_JOURNAL_INCONSISTENT");
                    }

                    return existing;
                }

                await journal.beginCompletion(

                    authority,context.mediaId

                );

                snapshot=await journal.readUpload(

                    authority,context.mediaId

                );

                await context.assertActive();

                const result=await completion.completeOriginal({

                    scope:context.scope,

                    upload:snapshot.upload,

                    parts:snapshot.parts,

                    operationAuthority:context,

                    signal:context.signal

                });

                if(

                    result.storageCompleted!==true ||

                    result.contentVerified!==true ||

                    !result.receipt

                ) {

                    throw Error("ORIGINAL_VERIFICATION_REQUIRED");
                }

                await context.assertActive();

                const committed=
                    await journal.confirmVerifiedOriginal(

                        authority,

                        context.mediaId,

                        result.receipt

                    );

                if(

                    committed.status!=="VERIFIED" ||

                    committed.readyForCustomerCommit!==true

                ) {

                    throw Error("MEDIA_VERIFIED_COMMIT_REQUIRED");
                }

                const final=publicStatus(

                    await journal.readUpload(

                        authority,context.mediaId

                    )
                );

                if(!final.readyForCustomerCommit) {

                    throw Error("MEDIA_VERIFIED_READBACK_REQUIRED");
                }

                return final;
            }
        );
    }

    return Object.freeze({

        start,

        status,

        uploadPart,

        finish

    });
}

module.exports=Object.freeze({

    createIntegratedMediaWorkflow

});