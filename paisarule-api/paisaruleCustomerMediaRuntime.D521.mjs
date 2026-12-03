import { webcrypto } from "node:crypto";

import {
    createBoundStorageDispatch
} from "./paisaruleBoundStorageDispatch.D521.mjs";

import runtimeModule
    from "./paisaruleMediaRuntimeAuthority.D521.js";

import journalModule
    from "./paisaruleCustomerMediaJournal.D521.js";

import lockModule
    from "./paisaruleMediaOperationCoordinator.D521.js";

import intentModule
    from "./paisaruleMediaIntentTransaction.D521.js";

import dispatchModule
    from "./paisaruleMediaDispatchTransaction.D521.js";

import workflowModule
    from "./paisaruleIntegratedMediaWorkflow.D521.js";

import recoveryModule
    from "./paisaruleAuthenticatedMediaRecovery.D521.js";

import replacementModule
    from "./paisaruleAtomicMediaReplacement.D521.js";

import httpModule
    from "./paisaruleCustomerMediaHttp.D521.js";

import {
    createMediaApiAuthentication
} from "./paisaruleMediaApiAuthentication.D521.mjs";

import {
    createTrustedMediaReceipt
} from "./paisaruleTrustedMediaReceipt.D521.mjs";

const PREFIX="/owner/storage/customers/media/";

const ROUTES=new Set([
    PREFIX+"start",
    PREFIX+"status",
    PREFIX+"part",
    PREFIX+"finish",
    PREFIX+"replace"
]);

function denied(status,error) {

    return new Response(
        JSON.stringify({error}),
        {
            status,
            headers:{
                "Content-Type":"application/json",
                "Cache-Control":"no-store, private",
                "X-Content-Type-Options":"nosniff"
            }
        }
    );
}

export function createCustomerMediaRuntime({

    pool,

    lockPool,

    assertDatabaseIdentity,

    nonceAdmission,

    storage,

    completion,

    storageSecretHex,

    sendSignedRequest,

    secretHex,

    receiptSecretHex,

    env=process.env

}={}) {

    const enabled=
        env.PAISARULE_CUSTOMER_WRITE_RELEASE_APPROVED==="1" &&
        env.PAISARULE_CUSTOMER_MEDIA_RELEASE_APPROVED==="1";

    if(!enabled) {

        return Object.freeze({

            enabled:false,

            handle:async request=>

                ROUTES.has(new URL(request.url).pathname)

                    ? denied(403,"MEDIA_RELEASE_DISABLED")

                    : denied(404,"NOT_FOUND")

        });
    }

    if(

        !pool ||

        !lockPool ||

        lockPool===pool ||

        typeof assertDatabaseIdentity!=="function" ||

        typeof nonceAdmission?.admit!=="function" ||

        typeof sendSignedRequest!=="function"

    ) {

        throw Error("MEDIA_PRODUCTION_DEPENDENCIES_REQUIRED");
    }

    if(

        !/^[a-f0-9]{64}$/.test(secretHex || "") ||

        !/^[a-f0-9]{64}$/.test(receiptSecretHex || "") ||

        secretHex===receiptSecretHex

    ) {

        throw Error("INDEPENDENT_MEDIA_SECRETS_REQUIRED");
    }

    const runtime=
        runtimeModule.createMediaRuntimeAuthority({

            pool,

            assertDatabaseIdentity,

            env

        });

    const admitNonce=
        runtimeModule.createMediaNonceAdmission({

            secretHex,

            nonceAdmission

        });

    const authentication=createMediaApiAuthentication({

        secretHex,

        cryptoProvider:webcrypto,

        admitNonce,

        authenticateOwner:runtime.authenticateOwner

    });

    const receiptVerifier=createTrustedMediaReceipt({

        secretHex:receiptSecretHex,

        cryptoProvider:webcrypto

    });

    const operationBindings=new WeakMap();

    async function assertMediaAssociation(
        client,
        scope,
        operation,
        input
    ) {

        const scopeParams=[

            scope.ownerId,

            scope.businessId,

            scope.branchId

        ];

        await client.query(

            `SELECT
                set_config('paisarule.owner_id',$1,true),
                set_config('paisarule.business_id',$2,true),
                set_config('paisarule.branch_id',$3,true)`,

            scopeParams
        );

        // Draft lock precedes media mutations.
        // Customer Save uses the same draft boundary.

        const draft=await client.query(`

            SELECT

                draft_id,

                draft_payload->>'photoMediaId' AS selected_media,

                expires_at > clock_timestamp() AS active

            FROM public.paisarule_customer_drafts

            WHERE owner_id=$1::uuid

              AND business_id=$2::uuid

              AND branch_id=$3::uuid

              AND draft_id=$4::uuid

            FOR UPDATE

        `,[...scopeParams,input.draftId]);

        if(draft.rowCount!==1) {

            throw Error("MEDIA_DRAFT_ASSOCIATION_DENIED");
        }

        if(

            operation!=="status" &&

            operation!=="replace"

        ) {

            if(

                draft.rows[0].active!==true ||

                draft.rows[0].selected_media!==input.mediaId

            ) {

                throw Error("MEDIA_DRAFT_SELECTION_CHANGED");
            }

            const saved=await client.query(`

                SELECT 1

                FROM public.paisarule_customer_save_requests

                WHERE owner_id=$1::uuid

                  AND business_id=$2::uuid

                  AND branch_id=$3::uuid

                  AND draft_id=$4::uuid

                  AND operation IN ('CREATE','UPDATE')

                LIMIT 1

            `,[...scopeParams,input.draftId]);

            if(saved.rowCount!==0) {

                throw Error("CUSTOMER_SAVE_ALREADY_REQUESTED");
            }
        }

        if(operation!=="start") {

            const upload=await client.query(`

                SELECT media_id

                FROM public.paisarule_customer_media_uploads

                WHERE owner_id=$1::uuid

                  AND business_id=$2::uuid

                  AND branch_id=$3::uuid

                  AND media_id=$4::uuid

                  AND draft_id=$5::uuid

                FOR UPDATE

            `,[

                ...scopeParams,

                input.mediaId,

                input.draftId

            ]);

            if(upload.rowCount!==1) {

                throw Error("MEDIA_UPLOAD_ASSOCIATION_DENIED");
            }
        }
    }

    async function authorizeTransaction(client,authority) {

        const scope=await runtime.authorizeTransaction(

            client,

            authority
        );

        const operation=operationBindings.get(authority);

        if(!operation) {

            throw Error("MEDIA_OPERATION_CONTEXT_REQUIRED");
        }

        await assertMediaAssociation(

            client,

            scope,

            operation.name,

            operation.input

        );

        return scope;
    }

    async function authorizeOperation({

        identity,

        operation,

        input

    }) {

        const authority=identity.authority;

        if(operationBindings.has(authority)) {

            return false;
        }

        operationBindings.set(

            authority,

            Object.freeze({

                name:operation,

                input:Object.freeze({...input})

            })

        );

        const client=await pool.connect();

        let discard=false;

        try {

            await client.query("BEGIN");

            await assertDatabaseIdentity(client);

            await authorizeTransaction(

                client,

                authority

            );

            await client.query("ROLLBACK");

            return true;

        } catch {

            try {

                await client.query("ROLLBACK");

            } catch {

                discard=true;
            }

            operationBindings.delete(authority);

            return false;

        } finally {

            client.release(discard);
        }
    }

    const common={

        pool,

        assertDatabaseIdentity,

        authorizeTransaction

    };

    const underlyingOperationLock=
        lockModule.createMediaOperationLock({

            lockPool,

            assertDatabaseIdentity,

            authenticateScope:runtime.authenticateScope

        });

    const boundStorage=createBoundStorageDispatch({

        operationLock:underlyingOperationLock,

        secretHex:storageSecretHex,

        sendSignedRequest

    });

    const operationLock=boundStorage.operationLock;

    const journal=
        journalModule.createCustomerMediaJournal({

            ...common,

            verifyNativeUploadReceipt:
                receiptVerifier.verifyNativeUploadReceipt,

            verifyStoragePartReceipt:
                receiptVerifier.verifyStoragePartReceipt,

            verifyOriginalContentReceipt:
                receiptVerifier.verifyOriginalContentReceipt

        });

    const reserveIntent=
        intentModule.createMediaIntentTransaction(common);

    const reserveDispatch=
        dispatchModule.createMediaDispatchTransaction(common);

    const workflow=
        workflowModule.createIntegratedMediaWorkflow({

            journal,

            operationLock,

            reserveIntent,

            reserveDispatch,

            storage:boundStorage.storage,

            completion:boundStorage.completion

        });

    const recovery=
        recoveryModule.createAuthenticatedMediaRecovery({

            ...common,

            operationLock

        });

    const replacement=
        replacementModule.createAtomicMediaReplacement({

            ...common,

            operationLock

        });

    const handler=httpModule.createCustomerMediaHttp({

        releaseApproved:true,

        maxPartBytes:5242880,

        ...authentication,

        authorizeOperation,

        workflow,

        recovery,

        replacement

    });

    return Object.freeze({

        enabled:true,

        handle:handler.handle,

        authorizeRemoteProof:
            boundStorage.authorizeRemoteProof,

        activeCount:boundStorage.activeCount

    });
}