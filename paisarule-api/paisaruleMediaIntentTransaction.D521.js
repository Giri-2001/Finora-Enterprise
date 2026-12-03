"use strict";

const {
    reservePartIntent
}=require("./paisaruleMediaPartIntent.D521.js");

function createMediaIntentTransaction({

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

        throw Error("MEDIA_INTENT_TRANSACTION_BINDINGS_REQUIRED");
    }

    return async function reserveIntent(

        authority,

        upload,

        input

    ) {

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

                throw Error("INVALID_MEDIA_INTENT_RUNTIME");
            }

            const scope=await authorizeTransaction(

                client,authority

            );

            if(!scope || scope.role!=="OWNER") {

                throw Error("VERIFIED_OWNER_REQUIRED");
            }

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

            `,[

                scope.ownerId,

                scope.businessId,

                scope.branchId

            ]);

            const intent=await reservePartIntent({

                client,

                scope,

                upload,

                input

            });

            await client.query("COMMIT");

            return Object.freeze({

                ...intent,

                committed:true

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

    createMediaIntentTransaction

});