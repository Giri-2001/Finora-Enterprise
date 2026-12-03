import {
    AsyncLocalStorage
} from "node:async_hooks";

import {
    createHash
} from "node:crypto";

import authorityModule
    from "./paisaruleActiveStorageAuthority.D521.js";

import {
    createRemoteMediaStorage
} from "./paisaruleRemoteMediaStorage.D521.mjs";

import {
    decodeMediaEnvelope
} from "./paisaruleInternalMediaEnvelope.D521.mjs";

const UUID=
 /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

export function createBoundStorageDispatch({

    operationLock,

    secretHex,

    sendSignedRequest,

    maxActive=256

}={}) {

    if(

        typeof operationLock?.run!=="function" ||

        typeof sendSignedRequest!=="function"

    ) {

        throw Error("STORAGE_DISPATCH_DEPENDENCIES_REQUIRED");
    }

    const contexts=new AsyncLocalStorage();

    const registry=

        authorityModule.createActiveStorageAuthority({

            maxActive

        });

    const wrappedLock=Object.freeze({

        async run(authority,mediaId,operation) {

            if(

                !UUID.test(mediaId || "") ||

                typeof operation!=="function"

            ) {

                throw Error("INVALID_MEDIA_OPERATION");
            }

            return operationLock.run(

                authority,

                mediaId,

                async context=>{

                    if(

                        !context ||

                        context.mediaId!==mediaId ||

                        typeof context.assertActive!=="function" ||

                        context.scope?.role!=="OWNER"

                    ) {

                        throw Error("INVALID_OPERATION_CONTEXT");
                    }

                    await context.assertActive();

                    return contexts.run(

                        context,

                        ()=>operation(context)

                    );
                }
            );
        }

    });

    async function guardedSend({

        proof,

        body,

        signal

    }) {

        const context=contexts.getStore();

        if(!context) {

            throw Error("ACTIVE_MEDIA_LOCK_REQUIRED");
        }

        signal?.throwIfAborted();

        context.signal?.throwIfAborted();

        await context.assertActive();

        const actualHash=createHash("sha256")

            .update(body)

            .digest("hex");

        if(proof.hash!==actualHash) {

            throw Error("STORAGE_BODY_HASH_MISMATCH");
        }

        const {metadata,binary}=

            decodeMediaEnvelope(body);

        const {scope,upload}=metadata;

        if(

            scope?.role!=="OWNER" ||

            scope.ownerId!==context.scope.ownerId ||

            scope.businessId!==context.scope.businessId ||

            scope.branchId!==context.scope.branchId ||

            upload?.media_id!==context.mediaId ||

            upload.owner_id!==scope.ownerId ||

            upload.business_id!==scope.businessId ||

            upload.branch_id!==scope.branchId

        ) {

            throw Error("ACTIVE_STORAGE_SCOPE_MISMATCH");
        }

        if(

            proof.operation==="part" &&

            binary.byteLength===0

        ) {

            throw Error("ORIGINAL_BINARY_REQUIRED");
        }

        const combined=new AbortController();

        const cancel=()=>combined.abort();

        const signals=[

            context.signal,

            signal

        ].filter(Boolean);

        for(const current of signals) {

            current.addEventListener(

                "abort",cancel,{once:true}

            );

            if(current.aborted) cancel();
        }

        try {

            return await registry.run({

                proof,

                signal:combined.signal,

                async assertActive() {

                    combined.signal.throwIfAborted();

                    await context.assertActive();

                    combined.signal.throwIfAborted();
                },

                send:()=>sendSignedRequest({

                    proof,

                    body,

                    signal:combined.signal

                })

            });

        } finally {

            for(const current of signals) {

                current.removeEventListener(

                    "abort",cancel

                );
            }
        }
    }

    const remote=createRemoteMediaStorage({

        secretHex,

        sendSignedRequest:guardedSend

    });

    return Object.freeze({

        operationLock:wrappedLock,

        storage:remote.storage,

        completion:remote.completion,

        authorizeRemoteProof:registry.authorize,

        activeCount:registry.activeCount

    });
}