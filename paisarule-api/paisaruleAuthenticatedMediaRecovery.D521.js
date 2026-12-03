"use strict";

const {
    classifyMediaRecovery
}=require("./paisaruleMediaRecovery.D521.js");

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function createAuthenticatedMediaRecovery({

    pool,

    assertDatabaseIdentity,

    authorizeTransaction,

    operationLock

}) {

    if(

        !pool ||

        typeof pool.connect!=="function" ||

        typeof assertDatabaseIdentity!=="function" ||

        typeof authorizeTransaction!=="function" ||

        !operationLock ||

        typeof operationLock.run!=="function"

    ) {

        throw Error("MEDIA_RECOVERY_BINDINGS_REQUIRED");
    }

    async function status(authority,input) {

        if(

            !input ||

            typeof input.mediaId!=="string" ||

            !UUID.test(input.mediaId) ||

            typeof input.draftId!=="string" ||

            !UUID.test(input.draftId)

        ) {

            throw Error("INVALID_MEDIA_RECOVERY_REQUEST");
        }

        const request=Object.freeze({

            mediaId:input.mediaId,

            draftId:input.draftId

        });

        return operationLock.run(

            authority,

            request.mediaId,

            async context=>{

                await context.assertActive();

                const client=await pool.connect();

                let discard=false;

                try {

                    await client.query(

                        "BEGIN ISOLATION LEVEL REPEATABLE READ"

                    );

                    await assertDatabaseIdentity(client);

                    await client.query(
                        "SET LOCAL search_path TO pg_catalog,public"
                    );

                    await client.query(
                        "SET LOCAL statement_timeout TO '8s'"
                    );

                    await client.query(
                        "SET LOCAL lock_timeout TO '3s'"
                    );

                    const roles=await client.query(`

                        SELECT

                            current_user AS runtime_user,

                            rolsuper,

                            rolbypassrls,

                            pg_has_role(

                                current_user,

                                'paisarule_api_runtime',

                                'MEMBER'

                            ) AS runtime_member

                        FROM pg_roles

                        WHERE rolname=current_user

                    `);

                    const role=roles.rows[0];

                    if(

                        !role ||

                        role.runtime_user!=="paisarule_api_login" ||

                        role.rolsuper ||

                        role.rolbypassrls ||

                        role.runtime_member!==true

                    ) {

                        throw Error("INVALID_RECOVERY_RUNTIME");
                    }

                    const scope=await authorizeTransaction(

                        client,authority

                    );

                    if(

                        !scope ||

                        scope.role!=="OWNER" ||

                        !UUID.test(scope.ownerId || "") ||

                        !UUID.test(scope.businessId || "") ||

                        !UUID.test(scope.branchId || "") ||

                        scope.ownerId!==context.scope.ownerId ||

                        scope.businessId!==context.scope.businessId ||

                        scope.branchId!==context.scope.branchId

                    ) {

                        throw Error("MEDIA_RECOVERY_SCOPE_DENIED");
                    }

                    const tenant=[

                        scope.ownerId,

                        scope.businessId,

                        scope.branchId

                    ];

                    await client.query(`

                        SELECT

                            set_config(
                                'paisarule.owner_id',$1,true
                            ),

                            set_config(
                                'paisarule.business_id',$2,true
                            ),

                            set_config(
                                'paisarule.branch_id',$3,true
                            )

                    `,tenant);

                    const params=[

                        ...tenant,

                        request.mediaId

                    ];

                    const media=await client.query(`

                        SELECT *

                        FROM public.paisarule_customer_media_uploads

                        WHERE owner_id=$1::uuid

                          AND business_id=$2::uuid

                          AND branch_id=$3::uuid

                          AND media_id=$4::uuid

                    `,params);

                    if(

                        media.rowCount!==1 ||

                        media.rows[0].draft_id!==request.draftId

                    ) {

                        throw Error("SCOPED_RECOVERY_MEDIA_NOT_FOUND");
                    }

                    const upload=media.rows[0];

                    const parts=await client.query(`

                        SELECT *

                        FROM public.paisarule_customer_media_parts

                        WHERE owner_id=$1::uuid

                          AND business_id=$2::uuid

                          AND branch_id=$3::uuid

                          AND media_id=$4::uuid

                        ORDER BY part_number

                    `,params);

                    const dispatches=await client.query(`

                        SELECT operation_number

                        FROM public.paisarule_customer_media_dispatches

                        WHERE owner_id=$1::uuid

                          AND business_id=$2::uuid

                          AND branch_id=$3::uuid

                          AND media_id=$4::uuid

                        ORDER BY operation_number

                    `,params);

                    const recovery=classifyMediaRecovery({

                        scope,

                        upload,

                        parts:parts.rows,

                        dispatches:dispatches.rows

                    });

                    const draft=await client.query(`

                        SELECT

                            revision,

                            draft_payload->>'photoMediaId'
                                AS selected_media,

                            expires_at>clock_timestamp()
                                AS active

                        FROM public.paisarule_customer_drafts

                        WHERE owner_id=$1::uuid

                          AND business_id=$2::uuid

                          AND branch_id=$3::uuid

                          AND draft_id=$4::uuid

                    `,[...tenant,request.draftId]);

                    if(draft.rowCount!==1) {

                        throw Error("RECOVERY_DRAFT_NOT_FOUND");
                    }

                    const row=draft.rows[0];

                    const revision=Number(row.revision);

                    if(

                        !Number.isSafeInteger(revision) ||

                        revision<1

                    ) {

                        throw Error("INVALID_RECOVERY_DRAFT_REVISION");
                    }

                    const save=await client.query(`

                        SELECT status

                        FROM public.paisarule_customer_save_requests

                        WHERE owner_id=$1::uuid

                          AND business_id=$2::uuid

                          AND branch_id=$3::uuid

                          AND draft_id=$4::uuid

                          AND operation IN ('CREATE','UPDATE')

                        LIMIT 1

                    `,[...tenant,request.draftId]);

                    const saveRequested=save.rowCount!==0;

                    const currentMedia=

                        row.selected_media===request.mediaId;

                    const draftActive=row.active===true;

                    const mutable=

                        draftActive &&

                        !saveRequested &&

                        currentMedia &&

                        recovery.action!=="ABORTED" &&

                        recovery.action!=="READY";

                    if(context.signal?.aborted) {

                        throw Error("MEDIA_OPERATION_LOCK_LOST");
                    }

                    await client.query("COMMIT");

                    // Explicit public response.
                    // Never return native upload ID, R2 key,
                    // ETag, credentials or complete draft payload.

                    return Object.freeze({

                        mediaId:request.mediaId,

                        draftId:request.draftId,

                        revision,

                        action:recovery.action,

                        reason:recovery.reason || null,

                        originalBytes:Number(
                            upload.original_bytes
                        ),

                        originalSha256:

                            upload.original_sha256,

                        partBytes:Number(
                            upload.part_bytes
                        ),

                        partCount:Number(
                            upload.part_count
                        ),

                        confirmedParts:recovery.confirmedParts,

                        missingParts:recovery.missingParts,

                        uncertainParts:recovery.uncertainParts,

                        draftActive,

                        currentMedia,

                        saveRequested,

                        canContinueUpload:mutable,

                        canReplace:

                            mutable &&

                            recovery.action===
                                "REPLACEMENT_REQUIRED",

                        readyForCustomerCommit:

                            recovery.readyForCustomerCommit &&

                            draftActive &&

                            currentMedia &&

                            !saveRequested

                    });

                } catch(error) {

                    try {

                        await client.query("ROLLBACK");

                    } catch {

                        discard=true;
                    }

                    throw error;

                } finally {

                    client.release(discard);
                }
            }
        );
    }

    return Object.freeze({status});
}

module.exports=Object.freeze({

    createAuthenticatedMediaRecovery

});