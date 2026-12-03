"use strict";

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function validateOperation(mediaId,number) {

    if(

        typeof mediaId!=="string" ||

        !UUID.test(mediaId) ||

        !Number.isSafeInteger(number) ||

        number<0 ||

        number>10000

    ) {

        throw Error("INVALID_MEDIA_DISPATCH_OPERATION");
    }
}

function createMediaDispatchTransaction({

    pool,

    assertDatabaseIdentity,

    authorizeTransaction

}) {

    if(

        !pool ||

        typeof pool.connect!=="function" ||

        typeof assertDatabaseIdentity!=="function" ||

        typeof authorizeTransaction!=="function"

    ) {

        throw Error("MEDIA_DISPATCH_BINDINGS_REQUIRED");
    }

    return async function reserveDispatch(

        authority,

        mediaId,

        operationNumber

    ) {

        validateOperation(mediaId,operationNumber);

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

            const role=await client.query(`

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

            const row=role.rows[0];

            if(

                !row ||

                row.runtime_user!=="paisarule_api_login" ||

                row.rolsuper ||

                row.rolbypassrls ||

                row.runtime_member!==true

            ) {

                throw Error("INVALID_MEDIA_DISPATCH_RUNTIME");
            }

            const scope=await authorizeTransaction(

                client,authority

            );

            if(

                !scope ||

                scope.role!=="OWNER" ||

                !UUID.test(scope.ownerId || "") ||

                !UUID.test(scope.businessId || "") ||

                !UUID.test(scope.branchId || "")

            ) {

                throw Error("VERIFIED_OWNER_REQUIRED");
            }

            const params=[

                scope.ownerId,

                scope.businessId,

                scope.branchId,

                mediaId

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

            `,params.slice(0,3));

            const locked=await client.query(`

                SELECT *

                FROM public.paisarule_customer_media_uploads

                WHERE owner_id=$1::uuid

                  AND business_id=$2::uuid

                  AND branch_id=$3::uuid

                  AND media_id=$4::uuid

                FOR UPDATE

            `,params);

            if(locked.rowCount!==1) {

                throw Error("MEDIA_DISPATCH_UPLOAD_NOT_FOUND");
            }

            const upload=locked.rows[0];

            if(operationNumber===0) {

                if(

                    upload.status!=="CREATED" ||

                    upload.native_upload_id!==null

                ) {

                    throw Error("NATIVE_DISPATCH_STATE_INVALID");
                }

            } else {

                if(

                    upload.status!=="UPLOADING" ||

                    !upload.native_upload_id ||

                    operationNumber>Number(upload.part_count)

                ) {

                    throw Error("PART_DISPATCH_STATE_INVALID");
                }

                const intent=await client.query(`

                    SELECT native_upload_id

                    FROM public.paisarule_customer_media_part_intents

                    WHERE owner_id=$1::uuid

                      AND business_id=$2::uuid

                      AND branch_id=$3::uuid

                      AND media_id=$4::uuid

                      AND part_number=$5::integer

                `,[...params,operationNumber]);

                if(

                    intent.rowCount!==1 ||

                    intent.rows[0].native_upload_id!==
                        upload.native_upload_id

                ) {

                    throw Error("PART_DISPATCH_INTENT_REQUIRED");
                }

                const confirmed=await client.query(`

                    SELECT 1

                    FROM public.paisarule_customer_media_parts

                    WHERE owner_id=$1::uuid

                      AND business_id=$2::uuid

                      AND branch_id=$3::uuid

                      AND media_id=$4::uuid

                      AND part_number=$5::integer

                `,[...params,operationNumber]);

                if(confirmed.rowCount!==0) {

                    throw Error("PART_ALREADY_CONFIRMED");
                }
            }

            const inserted=await client.query(`

                INSERT INTO

                    public.paisarule_customer_media_dispatches

                (

                    owner_id,

                    business_id,

                    branch_id,

                    media_id,

                    operation_number

                )

                VALUES (

                    $1::uuid,

                    $2::uuid,

                    $3::uuid,

                    $4::uuid,

                    $5::integer

                )

                ON CONFLICT DO NOTHING

                RETURNING operation_number

            `,[...params,operationNumber]);

            if(inserted.rowCount!==1) {

                throw Error("MEDIA_REMOTE_RECOVERY_REQUIRED");
            }

            await client.query("COMMIT");

            return Object.freeze({

                committed:true,

                mediaId,

                operationNumber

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
    };
}

module.exports=Object.freeze({

    createMediaDispatchTransaction,

    validateOperation

});