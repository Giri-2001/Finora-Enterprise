import {
    createInternalMediaProtocol
} from "./paisaruleInternalMediaProtocol.D521.mjs";

import {
    decodeMediaEnvelope
} from "./paisaruleInternalMediaEnvelope.D521.mjs";

import {
    createTrustedR2StorageBinding
} from "./paisaruleTrustedR2StorageBinding.D521.mjs";

import {
    createTrustedR2Completion
} from "./paisaruleTrustedR2Completion.D521.mjs";

const PREFIX="/internal/customer-media/";

const OPS=new Set(["start","part","finish"]);

const SHA=/^[a-f0-9]{64}$/;

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const MAX_BODY=4+9*1024*1024;

function json(status,data) {

    return new Response(JSON.stringify(data),{

        status,

        headers:{

            "Content-Type":"application/json",

            "Cache-Control":"no-store, private",

            "X-Content-Type-Options":"nosniff"

        }
    });
}

async function readBounded(request) {

    const reader=request.body?.getReader();

    if(!reader) {

        throw Error("BODY_REQUIRED");
    }

    const chunks=[];

    let size=0;

    try {

        for(;;) {

            const result=await reader.read();

            if(result.done) break;

            size+=result.value.byteLength;

            if(size>MAX_BODY) {

                await reader.cancel();

                throw Error("BODY_LIMIT_EXCEEDED");
            }

            chunks.push(result.value);
        }

    } finally {

        reader.releaseLock();
    }

    const body=new Uint8Array(size);

    let offset=0;

    for(const chunk of chunks) {

        body.set(chunk,offset);

        offset+=chunk.byteLength;
    }

    return body;
}

export function createInternalMediaReceiver({

    releaseApproved=false,

    bucket,

    secretHex,

    receiptSecretHex,

    admitNonce,

    assertRemoteOperation,

    cryptoProvider=globalThis.crypto,

    now=Date.now,

    createDigestStream

}={}) {

    if(releaseApproved!==true) {

        return Object.freeze({

            enabled:false,

            handle:async()=>json(
                403,{error:"STORAGE_RELEASE_DISABLED"}
            )

        });
    }

    if(

        !SHA.test(secretHex || "") ||

        !SHA.test(receiptSecretHex || "") ||

        secretHex===receiptSecretHex ||

        typeof admitNonce!=="function" ||

        typeof assertRemoteOperation!=="function"

    ) {

        throw Error("TRUSTED_RECEIVER_BINDINGS_REQUIRED");
    }

    const protocol=createInternalMediaProtocol({

        secretHex,

        cryptoProvider,

        now

    });

    const storage=createTrustedR2StorageBinding({

        bucket,

        secretHex:receiptSecretHex,

        cryptoProvider,

        now

    });

    const activeOperations=new WeakMap();

    const completion=createTrustedR2Completion({

        bucket,

        secretHex:receiptSecretHex,

        cryptoProvider,

        ...(createDigestStream ?
            {createDigestStream}:{}),

        async assertOperationAuthority(context) {

            const admitted=activeOperations.get(

                context.operationAuthority

            );

            if(

                !admitted ||

                admitted.scope!==context.scope ||

                admitted.upload!==context.upload

            ) {

                return false;
            }

            return await assertRemoteOperation(

                admitted

            )===true;
        }
    });

    async function handle(request) {

        const url=new URL(request.url);

        const operation=url.pathname.slice(
            PREFIX.length
        );

        if(

            !url.pathname.startsWith(PREFIX) ||

            !OPS.has(operation) ||

            url.search

        ) {

            return json(404,{error:"NOT_FOUND"});
        }

        if(request.method!=="POST") {

            return json(405,{

                error:"METHOD_NOT_ALLOWED"

            });
        }

        const h=request.headers;

        if(

            h.has("cookie") ||

            h.has("origin") ||

            h.has("content-encoding") ||

            h.get("content-type")!==
                "application/octet-stream"

        ) {

            return json(403,{

                error:"INTERNAL_REQUEST_REQUIRED"

            });
        }

        const proof={

            operation,

            timestamp:Number(
                h.get("x-pr-media-time")
            ),

            nonce:h.get("x-pr-media-nonce"),

            hash:h.get("x-pr-media-hash"),

            signature:h.get("x-pr-media-signature")

        };

        if(

            !UUID.test(proof.nonce || "") ||

            !SHA.test(proof.hash || "") ||

            !SHA.test(proof.signature || "") ||

            !Number.isSafeInteger(proof.timestamp) ||

            Math.abs(now()-proof.timestamp)>30000

        ) {

            return json(401,{

                error:"STORAGE_AUTH_REQUIRED"

            });
        }

        try {

            const body=await readBounded(request);

            if(!await protocol.verify(

                proof,

                body,

                admitNonce

            )) {

                return json(403,{

                    error:"STORAGE_AUTH_DENIED"

                });
            }

            const {

                metadata,

                binary

            }=decodeMediaEnvelope(body);

            const {scope,upload}=metadata;

            if(

                scope?.role!=="OWNER" ||

                !UUID.test(scope.ownerId || "") ||

                !UUID.test(scope.businessId || "") ||

                !UUID.test(scope.branchId || "") ||

                !UUID.test(upload?.media_id || "") ||

                !UUID.test(upload?.draft_id || "") ||

                upload.owner_id!==scope.ownerId ||

                upload.business_id!==scope.businessId ||

                upload.branch_id!==scope.branchId

            ) {

                return json(403,{

                    error:"STORAGE_SCOPE_DENIED"

                });
            }

            if(

                operation!=="part" &&

                binary.byteLength!==0

            ) {

                return json(400,{

                    error:"UNEXPECTED_BINARY_BODY"

                });
            }

            const context=Object.freeze({

                operation,

                proof,

                scope,

                upload,

                metadata

            });

            // Production must independently confirm
            // the current Railway operation authority.

            if(

                await assertRemoteOperation(context)

                    !==true

            ) {

                return json(403,{

                    error:"STORAGE_OPERATION_DENIED"

                });
            }

            if(operation==="start") {

                return json(200,

                    await storage.startNative(

                        scope,upload

                    )
                );
            }

            if(operation==="part") {

                if(

                    binary.byteLength===0 ||

                    !Number.isInteger(
                        metadata.partNumber
                    ) ||

                    metadata.partNumber<1 ||

                    metadata.partNumber>10000 ||

                    !SHA.test(
                        metadata.expectedSha256 || ""
                    )

                ) {

                    return json(400,{

                        error:"INVALID_ORIGINAL_PART"

                    });
                }

                const receipt=await storage.storePart(

                    scope,

                    upload,

                    metadata.partNumber,

                    binary,

                    metadata.expectedSha256

                );

                return json(200,{receipt});
            }

            if(!Array.isArray(metadata.parts)) {

                return json(400,{

                    error:"INVALID_COMPLETION_PARTS"

                });
            }

            const authority=Object.freeze({});

            activeOperations.set(authority,context);

            try {

                const result=

                    await completion.completeOriginal({

                        scope,

                        upload,

                        parts:metadata.parts,

                        operationAuthority:authority,

                        signal:request.signal

                    });

                return json(200,result);

            } finally {

                activeOperations.delete(authority);
            }

        } catch {

            // Never expose internal keys, database
            // errors or R2 multipart credentials.

            return json(503,{

                error:"STORAGE_RECONCILIATION_REQUIRED"

            });
        }
    }

    return Object.freeze({

        enabled:true,

        handle

    });
}