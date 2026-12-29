"use strict";

const {
    projectCustomer
}=require("./paisaruleNotificationCustomerBinding.T7.cjs");

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function tenantScope(scope){
    if(!scope ||
       ![scope.ownerId,scope.businessId,scope.branchId]
         .every(x=>typeof x==="string" && UUID.test(x))){
        throw Error("DISPATCH_DATABASE_SCOPE_INVALID");
    }

    return [
        scope.ownerId.toLowerCase(),
        scope.businessId.toLowerCase(),
        scope.branchId.toLowerCase()
    ];
}

function notificationId(id){
    const value=String(id);

    if(!/^[1-9]\d{0,18}$/.test(value) ||
       BigInt(value)>9223372036854775807n){
        throw Error("DISPATCH_NOTIFICATION_ID_INVALID");
    }

    return value;
}

function createDispatcherDatabase({
    pool,
    verifyDatabaseIdentity
}={}){
    if(
        typeof pool?.connect!=="function" ||
        typeof verifyDatabaseIdentity!=="function"
    ){
        throw Error("DISPATCH_DATABASE_DEPENDENCIES_REQUIRED");
    }

    async function transaction(scope,fn){
        const tenant=scope===null
            ? ["","",""]
            : tenantScope(scope);

        if(typeof fn!=="function"){
            throw Error("DISPATCH_TRANSACTION_CALLBACK_REQUIRED");
        }

        const client=await pool.connect();

        let begun=false;
        let committed=false;
        let commitAttempted=false;
        let discard=false;

        try{
            const role=await client.query(`
                SELECT
                    current_user::text AS current_role,
                    session_user::text AS login_role,
                    r.rolsuper,
                    r.rolbypassrls,
                    r.rolcreaterole,
                    r.rolcreatedb,
                    pg_has_role(
                        session_user,
                        'paisarule_notification_dispatcher',
                        'MEMBER'
                    ) AS dispatcher_member,
                    pg_has_role(
                        session_user,
                        'paisarule_notification_dispatcher',
                        'USAGE'
                    ) AS dispatcher_inherited
                FROM pg_catalog.pg_roles r
                WHERE r.rolname=session_user
            `);

            const identity=role.rows[0];

            if(
                role.rowCount!==1 ||
                identity.current_role!==
                    "paisarule_notification_dispatcher_login" ||
                identity.login_role!==identity.current_role ||
                identity.rolsuper!==false ||
                identity.rolbypassrls!==false ||
                identity.rolcreaterole!==false ||
                identity.rolcreatedb!==false ||
                identity.dispatcher_member!==true ||
                identity.dispatcher_inherited!==false
            ){
                discard=true;
                throw Error("DISPATCH_DATABASE_ROLE_DENIED");
            }

            if(await verifyDatabaseIdentity(client)!==true){
                discard=true;
                throw Error("DISPATCH_DATABASE_IDENTITY_DENIED");
            }

            await client.query("BEGIN");
            begun=true;

            await client.query(
                "SET LOCAL statement_timeout='15s'"
            );

            await client.query(
                "SET LOCAL lock_timeout='5s'"
            );

            await client.query(
                "SET LOCAL ROLE paisarule_notification_dispatcher"
            );

            await client.query(`
                SELECT
                    set_config('paisarule.owner_id',$1,true),
                    set_config('paisarule.business_id',$2,true),
                    set_config('paisarule.branch_id',$3,true)
            `,tenant);

            const result=await fn(client);

            const current=await client.query(`
                SELECT
                    current_user::text AS role,
                    current_setting('paisarule.owner_id',true)
                        AS owner_id,
                    current_setting('paisarule.business_id',true)
                        AS business_id,
                    current_setting('paisarule.branch_id',true)
                        AS branch_id
            `);

            const actual=current.rows[0];

            if(
                current.rowCount!==1 ||
                actual.role!=="paisarule_notification_dispatcher" ||
                actual.owner_id!==tenant[0] ||
                actual.business_id!==tenant[1] ||
                actual.branch_id!==tenant[2]
            ){
                throw Error("DISPATCH_TRANSACTION_SCOPE_CHANGED");
            }

            commitAttempted=true;

            const confirmation=await client.query("COMMIT");

            if(confirmation.command!=="COMMIT"){
                throw Error("DISPATCH_COMMIT_NOT_CONFIRMED");
            }

            committed=true;

            return result;

        }catch(error){

            if(begun && !committed){
                try{
                    await client.query("ROLLBACK");
                }catch{
                    discard=true;
                }
            }

            if(commitAttempted && !committed){
                discard=true;
                throw Error("DISPATCH_COMMIT_UNCERTAIN");
            }

            // Discard connections on any failed operation.
            discard=true;
            throw error;

        }finally{
            client.release(discard);
        }
    }

    function withTransaction(scope,fn){
        tenantScope(scope);
        return transaction(scope,fn);
    }

    async function discoverDue(limit=25){
        if(!Number.isInteger(limit) ||
           limit<1 || limit>100){
            throw Error("DISPATCH_DISCOVERY_LIMIT_INVALID");
        }

        return transaction(null,async client=>{
            const result=await client.query(`
                SELECT
                    notification_id::text,
                    owner_id::text,
                    business_id::text,
                    branch_id::text

                FROM public.paisarule_t7_dispatch_due(
                    $1::integer
                )
            `,[limit]);

            return result.rows.map(row=>Object.freeze({
                notificationId:notificationId(
                    row.notification_id
                ),
                scope:Object.freeze({
                    ownerId:row.owner_id,
                    businessId:row.business_id,
                    branchId:row.branch_id
                })
            }));
        });
    }

    async function loadContext(client,scope,id){
        const tenant=tenantScope(scope);
        const reference=notificationId(id);

        const event=await client.query(`
            SELECT customer_id
            FROM public.paisarule_notification_outbox
            WHERE owner_id=$1::uuid
              AND business_id=$2::uuid
              AND branch_id=$3::uuid
              AND notification_id=$4::bigint
        `,[...tenant,reference]);

        if(event.rowCount!==1){
            throw Error("DISPATCH_CONTEXT_EVENT_NOT_FOUND");
        }

        const customerId=event.rows[0].customer_id;

        const found=await client.query(`
            SELECT customer_id,profile
            FROM public.paisarule_t7_dispatch_customer($1)
        `,[customerId]);

        if(found.rowCount>1){
            throw Error("DISPATCH_CONTEXT_CUSTOMER_CONFLICT");
        }

        let customer;

        if(found.rowCount===0){
            customer={customerId,email:null};
        }else{
            try{
                customer=projectCustomer(
                    found.rows[0],scope,customerId
                );
            }catch(error){
                if(error.message!=="NOTIFICATION_CUSTOMER_INACTIVE"){
                    throw error;
                }

                customer={customerId,email:null};
            }
        }

        const preference=await client.query(`
            SELECT
                enabled,verified_email,
                email_verified_at,consent_at,revision

            FROM public.paisarule_notification_preferences

            WHERE owner_id=$1::uuid
              AND business_id=$2::uuid
              AND branch_id=$3::uuid
              AND customer_id=$4

            FOR UPDATE
        `,[...tenant,customerId]);

        if(preference.rowCount>1){
            throw Error("DISPATCH_CONTEXT_PREFERENCE_CONFLICT");
        }

        const business=await client.query(`
            SELECT business_name,branch_name
            FROM public.paisarule_t7_dispatch_business()
        `);

        if(business.rowCount!==1){
            throw Error("DISPATCH_CONTEXT_BUSINESS_NOT_ACTIVE");
        }

        return {
            customer,
            preference:preference.rows[0] || null,
            business:{
                businessName:business.rows[0].business_name,
                branchName:business.rows[0].branch_name
            }
        };
    }

    return Object.freeze({
        withTransaction,
        discoverDue,
        loadContext
    });
}

module.exports=Object.freeze({
    createDispatcherDatabase
});