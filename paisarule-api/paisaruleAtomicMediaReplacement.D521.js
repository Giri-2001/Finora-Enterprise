"use strict";

const {createHash}=require("node:crypto");

const {
    classifyMediaRecovery
}=require("./paisaruleMediaRecovery.D521.js");

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const SHA=/^[a-f0-9]{64}$/;

function replacementId(scope,oldMediaId) {

    const bytes=createHash("sha256")
        .update(JSON.stringify([

            "PAISARULE_MEDIA_REPLACEMENT_V1",

            scope.ownerId,

            scope.businessId,

            scope.branchId,

            oldMediaId

        ]))
        .digest()
        .subarray(0,16);

    // Deterministic UUID-shaped replacement identity.
    // Same retired media produces the same replacement ID.

    bytes[6]=(bytes[6]&15)|128;

    bytes[8]=(bytes[8]&63)|128;

    const hex=bytes.toString("hex");

    return [

        hex.slice(0,8),

        hex.slice(8,12),

        hex.slice(12,16),

        hex.slice(16,20),

        hex.slice(20,32)

    ].join("-");
}

function validateInput(input) {

    if(

        !input ||

        typeof input!=="object" ||

        !UUID.test(input.draftId || "") ||

        !UUID.test(input.mediaId || "") ||

        !Number.isSafeInteger(input.revision) ||

        input.revision<1 ||

        input.revision>=Number.MAX_SAFE_INTEGER ||

        !Number.isSafeInteger(input.originalBytes) ||

        input.originalBytes<1 ||

        input.originalBytes>5*1024**4 ||

        !SHA.test(input.originalSha256 || "")

    ) {

        throw Error("INVALID_MEDIA_REPLACEMENT_REQUEST");
    }
}

function createAtomicMediaReplacement({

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

        throw Error("MEDIA_REPLACEMENT_BINDINGS_REQUIRED");
    }

    async function replace(authority,input) {

        validateInput(input);

        const request=Object.freeze({...input});

        return operationLock.run(

            authority,

            request.mediaId,

            async context=>{

                await context.assertActive();

                const client=await pool.connect();

                let discard=false;

                try {

                    await client.query("BEGIN");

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

                        throw Error("INVALID_REPLACEMENT_RUNTIME");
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

                        throw Error("MEDIA_REPLACEMENT_SCOPE_DENIED");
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

                    const draftParams=[

                        ...tenant,

                        request.draftId

                    ];

                    // Same lock order as atomic Customer Save:
                    // draft first, then media.

                    const drafts=await client.query(`

                        SELECT *

                        FROM public.paisarule_customer_drafts

                        WHERE owner_id=$1::uuid

                          AND business_id=$2::uuid

                          AND branch_id=$3::uuid

                          AND draft_id=$4::uuid

                          AND expires_at>clock_timestamp()

                        FOR UPDATE

                    `,draftParams);

                    if(drafts.rowCount!==1) {

                        throw Error("ACTIVE_REPLACEMENT_DRAFT_REQUIRED");
                    }

                    const draft=drafts.rows[0];

                    const saves=await client.query(`

                        SELECT 1

                        FROM public.paisarule_customer_save_requests

                        WHERE owner_id=$1::uuid

                          AND business_id=$2::uuid

                          AND branch_id=$3::uuid

                          AND draft_id=$4::uuid

                        LIMIT 1

                    `,draftParams);

                    if(saves.rowCount!==0) {

                        throw Error("CUSTOMER_SAVE_ALREADY_REQUESTED");
                    }

                    const oldParams=[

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

                        FOR UPDATE

                    `,oldParams);

                    if(media.rowCount!==1) {

                        throw Error("REPLACEMENT_MEDIA_NOT_FOUND");
                    }

                    const old=media.rows[0];

                    if(

                        old.draft_id!==request.draftId

                    ) {

                        throw Error("REPLACEMENT_ORIGINAL_IDENTITY_MISMATCH");
                    }

                    const nextPartBytes=
                        Number(old.part_bytes);

                    const nextPartCount=
                        Math.ceil(
                            request.originalBytes /
                            nextPartBytes
                        );

                    if(
                        !Number.isSafeInteger(nextPartBytes) ||
                        nextPartBytes<5242880 ||
                        nextPartBytes>5368709120 ||
                        !Number.isSafeInteger(nextPartCount) ||
                        nextPartCount<1 ||
                        nextPartCount>10000
                    ) {
                        throw Error("INVALID_REPLACEMENT_PART_PLAN");
                    }

                    const nextId=replacementId(

                        scope,request.mediaId

                    );

                    const nextKey=

                        `customers/${scope.ownerId}/`+

                        `${scope.businessId}/${scope.branchId}/`+

                        `${nextId}/original`;

                    const nextParams=[...tenant,nextId];

                    // Idempotent recovery after lost COMMIT response.

                    if(
                        old.status==="ABORTED" ||
                        (
                            old.status==="VERIFIED" &&
                            draft.draft_payload?.photoMediaId===nextId
                        )
                    ) {

                        if(

                            draft.draft_payload?.photoMediaId!==nextId ||

                            Number(draft.revision)!==request.revision+1

                        ) {

                            throw Error("REPLACEMENT_REPLAY_CONFLICT");
                        }

                        const existing=await client.query(`

                            SELECT *

                            FROM public.paisarule_customer_media_uploads

                            WHERE owner_id=$1::uuid

                              AND business_id=$2::uuid

                              AND branch_id=$3::uuid

                              AND media_id=$4::uuid

                        `,nextParams);

                        const row=existing.rows[0];

                        if(

                            existing.rowCount!==1 ||

                            row.draft_id!==request.draftId ||

                            row.status==="ABORTED" ||

                            row.object_key!==nextKey ||

                            Number(row.original_bytes)!==
                                request.originalBytes ||

                            row.original_sha256!==
                                request.originalSha256 ||

                            Number(row.part_bytes)!==
                                Number(old.part_bytes) ||

                            Number(row.part_count)!==nextPartCount

                        ) {

                            throw Error("REPLACEMENT_REPLAY_IDENTITY_MISMATCH");
                        }

                        await client.query("COMMIT");

                        return {

                            committed:true,

                            replayed:true,

                            mediaId:nextId,

                            previousMediaId:request.mediaId,

                            draftId:request.draftId,

                            revision:Number(draft.revision)

                        };
                    }

                    if(

                        Number(draft.revision)!==request.revision ||

                        draft.draft_payload?.photoMediaId!==
                            request.mediaId

                    ) {

                        throw Error("REPLACEMENT_DRAFT_REVISION_CONFLICT");
                    }

                    const parts=await client.query(`

                        SELECT *

                        FROM public.paisarule_customer_media_parts

                        WHERE owner_id=$1::uuid

                          AND business_id=$2::uuid

                          AND branch_id=$3::uuid

                          AND media_id=$4::uuid

                        ORDER BY part_number

                    `,oldParams);

                    const dispatches=await client.query(`

                        SELECT operation_number

                        FROM public.paisarule_customer_media_dispatches

                        WHERE owner_id=$1::uuid

                          AND business_id=$2::uuid

                          AND branch_id=$3::uuid

                          AND media_id=$4::uuid

                        ORDER BY operation_number

                    `,oldParams);

                    const recovery=classifyMediaRecovery({

                        scope,

                        upload:old,

                        parts:parts.rows,

                        dispatches:dispatches.rows

                    });

                    const differentOriginal=
                        Number(old.original_bytes)!==
                            request.originalBytes ||
                        old.original_sha256!==
                            request.originalSha256;

                    const restartRequired=
                        recovery.action==="REPLACEMENT_REQUIRED" &&
                        ["CREATED","UPLOADING"].includes(old.status);

                    const explicitReplacement=
                        differentOriginal &&
                        ["CREATED","UPLOADING","VERIFIED"].includes(
                            old.status
                        );

                    if(
                        !restartRequired &&
                        !explicitReplacement
                    ) {
                        throw Error("MEDIA_REPLACEMENT_NOT_REQUIRED");
                    }

                    if(old.status!=="VERIFIED") {
const retired=await client.query(`

                        UPDATE public.paisarule_customer_media_uploads

                        SET status='ABORTED',

                            updated_at=clock_timestamp()

                        WHERE owner_id=$1::uuid

                          AND business_id=$2::uuid

                          AND branch_id=$3::uuid

                          AND media_id=$4::uuid

                          AND status IN ('CREATED','UPLOADING')

                        RETURNING media_id

                    `,oldParams);

                    if(retired.rowCount!==1) {

                        throw Error("OLD_MEDIA_RETIREMENT_FAILED");
                    }

                    }

                    const registered=await client.query(`

                        INSERT INTO

                        public.paisarule_customer_media_uploads

                        (

                            owner_id,

                            business_id,

                            branch_id,

                            media_id,

                            draft_id,

                            original_bytes,

                            original_sha256,

                            part_bytes,

                            part_count,

                            object_key,

                            status

                        )

                        VALUES (

                            $1::uuid,

                            $2::uuid,

                            $3::uuid,

                            $4::uuid,

                            $5::uuid,

                            $6::bigint,

                            $7,

                            $8::bigint,

                            $9::integer,

                            $10,

                            'CREATED'

                        )

                        RETURNING media_id

                    `,[

                        ...nextParams,

                        request.draftId,

                        request.originalBytes,
                        request.originalSha256,
                        nextPartBytes,
                        nextPartCount,
                        nextKey

                    ]);

                    if(registered.rowCount!==1) {

                        throw Error("REPLACEMENT_MEDIA_REGISTRATION_FAILED");
                    }

                    const updated=await client.query(`

                        UPDATE public.paisarule_customer_drafts

                        SET draft_payload=jsonb_set(

                                draft_payload,

                                '{photoMediaId}',

                                to_jsonb($5::text),

                                false

                            ),

                            revision=revision+1,

                            updated_at=clock_timestamp()

                        WHERE owner_id=$1::uuid

                          AND business_id=$2::uuid

                          AND branch_id=$3::uuid

                          AND draft_id=$4::uuid

                          AND revision=$6::bigint

                          AND draft_payload->>'photoMediaId'=$7

                        RETURNING revision

                    `,[

                        ...draftParams,

                        nextId,

                        request.revision,

                        request.mediaId

                    ]);

                    if(updated.rowCount!==1) {

                        throw Error("ATOMIC_DRAFT_REPLACEMENT_FAILED");
                    }

                    if(context.signal?.aborted) {

                        throw Error("MEDIA_OPERATION_LOCK_LOST");
                    }

                    await client.query("COMMIT");

                    return Object.freeze({

                        committed:true,

                        replayed:false,

                        mediaId:nextId,

                        previousMediaId:request.mediaId,

                        draftId:request.draftId,

                        revision:Number(updated.rows[0].revision)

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

    return Object.freeze({replace});
}

module.exports=Object.freeze({

    createAtomicMediaReplacement,

    replacementId,

    validateInput

});