import {webcrypto} from "node:crypto";

import {
    createInternalMediaProtocol
} from "./paisaruleInternalMediaProtocol.D521.mjs";

import {
    encodeMediaEnvelope
} from "./paisaruleInternalMediaEnvelope.D521.mjs";

export function createRemoteMediaStorage({

    secretHex,

    sendSignedRequest

}) {

    if(typeof sendSignedRequest!=="function") {

        throw Error("TRUSTED_STORAGE_TRANSPORT_REQUIRED");
    }

    const protocol=createInternalMediaProtocol({

        secretHex,

        cryptoProvider:webcrypto

    });

    async function invoke(

        operation,

        metadata,

        binary,

        signal

    ) {

        signal?.throwIfAborted();

        const body=encodeMediaEnvelope(

            metadata,

            binary

        );

        const proof=await protocol.sign(

            operation,

            body

        );

        const result=await sendSignedRequest({

            proof,

            body,

            signal

        });

        signal?.throwIfAborted();

        if(

            !result ||

            typeof result!=="object" ||

            !result.receipt

        ) {

            throw Error("TRUSTED_STORAGE_RESULT_REQUIRED");
        }

        // The existing PostgreSQL Journal must
        // independently verify every signed receipt.

        return result;
    }

    const storage=Object.freeze({

        async startNative(scope,upload) {

            return invoke("start",{

                scope,

                upload

            });
        },

        async storePart(

            scope,

            upload,

            partNumber,

            binary,

            expectedSha256

        ) {

            const result=await invoke(

                "part",

                {

                    scope,

                    upload,

                    partNumber,

                    expectedSha256

                },

                new Uint8Array(binary)

            );

            return result.receipt;
        }

    });

    const completion=Object.freeze({

        async completeOriginal({

            scope,

            upload,

            parts,

            operationAuthority,

            signal

        }) {

            if(

                typeof operationAuthority?.assertActive
                    !=="function"

            ) {

                throw Error("MEDIA_OPERATION_LOCK_REQUIRED");
            }

            await operationAuthority.assertActive();

            const result=await invoke(

                "finish",

                {scope,upload,parts},

                undefined,

                signal

            );

            await operationAuthority.assertActive();

            if(

                result.storageCompleted!==true ||

                result.contentVerified!==true

            ) {

                throw Error("ORIGINAL_VERIFICATION_REQUIRED");
            }

            return result;
        }

    });

    return Object.freeze({storage,completion});
}