"use strict";

const {

    createHash,

    timingSafeEqual

}=require("node:crypto");

const {

    validateVerifiedMediaRow

}=require("./paisaruleVerifiedCustomerMedia.D521.js");

const UUID=

 /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const SHA=/^[a-f0-9]{64}$/;

const PREFIX=

    "/owner/storage/customers/media/original/";

function sameScope(a,b) {

    return a?.role==="OWNER" &&

        b?.role==="OWNER" &&

        UUID.test(a.ownerId || "") &&

        UUID.test(a.businessId || "") &&

        UUID.test(a.branchId || "") &&

        a.ownerId===b.ownerId &&

        a.businessId===b.businessId &&

        a.branchId===b.branchId;
}

function validBinding(authorization,binding) {

    const match=

        /^Bearer ([a-f0-9]{64})$/.exec(

            authorization || ""

        );

    if(!match || !SHA.test(binding || "")) {

        return false;
    }

    const expected=createHash("sha256")

        .update(

            "PAISARULE_BROWSER_BINDING_V1:"+match[1]

        )

        .digest();

    return timingSafeEqual(

        expected,

        Buffer.from(binding,"hex")

    );
}

function createCommittedPhotoRepository({

    pool,

    assertDatabaseIdentity,

    authenticateTransaction

}={}) {

    if(

        typeof pool?.connect!=="function" ||

        typeof assertDatabaseIdentity!=="function" ||

        typeof authenticateTransaction!=="function"

    ) {

        throw Error("COMMITTED_PHOTO_BINDINGS_REQUIRED");
    }

    async function authorizeMediaRead(input) {

        if(

            !input ||

            !UUID.test(input.mediaId || "") ||

            !validBinding(

                input.authorization,

                input.binding

            )

        ) {

            return null;
        }

        const client=await pool.connect();

        let discard=false;

        let transactionStarted=false;

        try {

            await client.query(

                "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"

            );

            transactionStarted=true;

            await assertDatabaseIdentity(client);

            await client.query(

                "SET LOCAL search_path TO pg_catalog,public"

            );

            await client.query(

                "SET LOCAL statement_timeout TO '4s'"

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

                FROM pg_catalog.pg_roles

                WHERE rolname=current_user

            `);

            const role=roles.rows[0];

            if(

                roles.rowCount!==1 ||

                role.runtime_user!==

                    "paisarule_api_login" ||

                role.rolsuper ||

                role.rolbypassrls ||

                role.runtime_member!==true

            ) {

                throw Error("PHOTO_READ_RUNTIME_DENIED");
            }

            // Derive identity from the active database
            // session, never from browser scope alone.

            const scope=await authenticateTransaction(

                client,

                input.authorization

            );

            if(!sameScope(scope,input.scope)) {

                await client.query("ROLLBACK");

                transactionStarted=false;

                return null;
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

            const media=await client.query(`

                SELECT

                    m.owner_id,

                    m.business_id,

                    m.branch_id,

                    m.draft_id,

                    m.media_id,

                    m.status,

                    m.original_bytes,

                    m.original_sha256,

                    m.stored_bytes,

                    m.stored_sha256,

                    m.object_key,

                    m.verified_at

                FROM

                    public.paisarule_customer_media_uploads m

                WHERE

                    m.owner_id=$1::uuid

                    AND m.business_id=$2::uuid

                    AND m.branch_id=$3::uuid

                    AND m.media_id=$4::uuid

                    AND m.status='VERIFIED'

                    AND EXISTS (

                        SELECT 1

                        FROM

                            public.paisarule_customer_save_requests s

                        JOIN public.paisarule_customers c

                          ON c.owner_id=s.owner_id

                         AND c.business_id=s.business_id

                         AND c.branch_id=s.branch_id

                         AND c.customer_id=s.customer_id

                        WHERE

                            s.owner_id=m.owner_id

                            AND s.business_id=m.business_id

                            AND s.branch_id=m.branch_id

                            AND s.draft_id=m.draft_id

                            AND s.operation IN ('CREATE','UPDATE')

                            AND s.status='COMMITTED'

                            AND c.profile->>'photo'=$5

                    )

            `,[

                ...tenant,

                input.mediaId,

                PREFIX+input.mediaId

            ]);

            if(media.rowCount!==1) {

                await client.query("ROLLBACK");

                transactionStarted=false;

                return null;
            }

            const row=media.rows[0];

            const verified=validateVerifiedMediaRow({

                scope,

                mediaId:input.mediaId,

                draftId:row.draft_id,

                row

            });

            await client.query("COMMIT");

            transactionStarted=false;

            return Object.freeze({

                allowed:true,

                customerCommitted:true,

                status:"VERIFIED",

                mediaId:verified.mediaId,

                ownerId:verified.ownerId,

                businessId:verified.businessId,

                branchId:verified.branchId,

                originalBytes:verified.originalBytes,

                sha256:verified.sha256,

                objectKey:verified.objectKey

            });

        } catch {

            if(transactionStarted) {

                try {

                    await client.query("ROLLBACK");

                } catch {

                    discard=true;
                }
            }

            return null;

        } finally {

            client.release(discard);
        }
    }

    return Object.freeze({

        authorizeMediaRead

    });
}

module.exports=Object.freeze({

    createCommittedPhotoRepository

});