"use strict";

const {
    LOGIN
}=require(
    "./paisaruleNotificationSchedulerTransaction.T7.cjs"
);

const {
    DATABASE,
    validateTrustedScopes,
    assertProductionSchedulerDatabaseIdentity
}=require(
    "./paisaruleNotificationReminderProductionRuntime.T7.cjs"
);

function command(result,expected){
    if(result?.command!==expected){
        throw Error(
            "REMINDER_SCOPE_COMMAND_NOT_CONFIRMED_"+expected
        );
    }
}

function emptySetting(value){
    return value===null || value==="";
}

async function verifyDiscoverySession(client,expectedDatabase){
    const result=await client.query(`
        /* T7_SCOPE_DISCOVERY_SESSION */
        SELECT
            current_database()::text AS database_name,
            session_user::text AS session_role,
            current_user::text AS active_role,
            current_setting(
                'transaction_read_only'
            ) AS read_only,
            current_setting(
                'paisarule.owner_id',true
            ) AS owner_id,
            current_setting(
                'paisarule.business_id',true
            ) AS business_id,
            current_setting(
                'paisarule.branch_id',true
            ) AS branch_id,
            r.rolcanlogin,
            r.rolsuper,
            r.rolbypassrls,
            r.rolinherit,
            r.rolcreatedb,
            r.rolcreaterole,
            r.rolreplication,
            (
                SELECT count(*)::integer
                FROM pg_catalog.pg_auth_members m
                WHERE m.member=r.oid
            ) AS membership_count,
            EXISTS (
                SELECT 1
                FROM pg_catalog.pg_auth_members m
                WHERE m.member=r.oid
                  AND m.roleid=
                    'paisarule_notification_scheduler'::regrole
                  AND m.set_option
                  AND NOT m.inherit_option
                  AND NOT m.admin_option
            ) AS scheduler_membership,
            pg_has_role(
                r.oid,
                'paisarule_api_login'::regrole,
                'MEMBER'
            ) AS api_login_member,
            pg_has_role(
                r.oid,
                'paisarule_api_runtime'::regrole,
                'MEMBER'
            ) AS api_runtime_member
        FROM pg_catalog.pg_roles r
        WHERE r.rolname=session_user
    `);

    const row=result?.rows?.[0];

    if(
        result?.rowCount!==1 ||
        !Array.isArray(result.rows) ||
        result.rows.length!==1 ||
        row?.database_name!==expectedDatabase ||
        row.session_role!==LOGIN ||
        row.active_role!==LOGIN ||
        row.read_only!=="on" ||
        row.rolcanlogin!==true ||
        row.rolsuper!==false ||
        row.rolbypassrls!==false ||
        row.rolinherit!==false ||
        row.rolcreatedb!==false ||
        row.rolcreaterole!==false ||
        row.rolreplication!==false ||
        row.membership_count!==1 ||
        row.scheduler_membership!==true ||
        row.api_login_member!==false ||
        row.api_runtime_member!==false ||
        !emptySetting(row.owner_id) ||
        !emptySetting(row.business_id) ||
        !emptySetting(row.branch_id)
    ){
        throw Error("REMINDER_SCOPE_SESSION_DENIED");
    }
}

function projectRows(result){
    if(
        !Array.isArray(result?.rows) ||
        !Number.isSafeInteger(result.rowCount) ||
        result.rowCount!==result.rows.length
    ){
        throw Error("REMINDER_SCOPE_RESULT_INVALID");
    }

    const scopes=result.rows.map(row=>{
        if(
            !row ||
            typeof row!=="object" ||
            Object.keys(row).sort().join(",")!==
                "branch_id,business_id,owner_id"
        ){
            throw Error("REMINDER_SCOPE_PROJECTION_DENIED");
        }

        return {
            ownerId:row.owner_id,
            businessId:row.business_id,
            branchId:row.branch_id
        };
    });

    return validateTrustedScopes(scopes);
}

function createTrustedScopeProvider({
    dedicatedPool,
    expectedDatabase,
    assertDatabaseIdentity
}={}){
    if(
        !dedicatedPool ||
        typeof dedicatedPool.connect!=="function" ||
        typeof expectedDatabase!=="string" ||
        !expectedDatabase ||
        expectedDatabase.trim()!==expectedDatabase ||
        typeof assertDatabaseIdentity!=="function"
    ){
        throw Error("REMINDER_SCOPE_DEPENDENCIES_REQUIRED");
    }

    return async function loadTrustedScopes(){
        if(arguments.length!==0){
            throw Error("REMINDER_EXTERNAL_SCOPE_DENIED");
        }

        const client=await dedicatedPool.connect();

        if(!client || typeof client.release!=="function"){
            throw Error("REMINDER_SCOPE_CLIENT_REQUIRED");
        }

        let transaction=false;
        let failure=null;
        let discard=false;

        try {
            if(typeof client.query!=="function"){
                throw Error("REMINDER_SCOPE_CLIENT_REQUIRED");
            }

            transaction=true;

            command(
                await client.query(
                    "BEGIN TRANSACTION READ ONLY"
                ),
                "BEGIN"
            );

            command(
                await client.query(
                    "SET LOCAL search_path TO pg_catalog, public"
                ),
                "SET"
            );

            command(
                await client.query(
                    "SET LOCAL statement_timeout TO '30s'"
                ),
                "SET"
            );

            command(
                await client.query(
                    "SET LOCAL lock_timeout TO '3s'"
                ),
                "SET"
            );

            await verifyDiscoverySession(
                client,expectedDatabase
            );

            await assertDatabaseIdentity(client);

            await verifyDiscoverySession(
                client,expectedDatabase
            );

            const result=await client.query(`
                /* T7_SCOPE_DISCOVERY_ROWS */
                SELECT
                    owner_id,
                    business_id,
                    branch_id
                FROM public.paisarule_t7_reminder_scopes()
                ORDER BY owner_id,business_id,branch_id
            `);

            const scopes=projectRows(result);

            await verifyDiscoverySession(
                client,expectedDatabase
            );

            command(
                await client.query("COMMIT"),
                "COMMIT"
            );

            transaction=false;

            return scopes;
        } catch(error){
            failure=error;
            discard=true;

            if(transaction){
                try {
                    command(
                        await client.query("ROLLBACK"),
                        "ROLLBACK"
                    );

                    transaction=false;
                } catch(rollbackError){
                    failure=new AggregateError(
                        [error,rollbackError],
                        "REMINDER_SCOPE_ROLLBACK_UNCONFIRMED"
                    );
                }
            }

            throw failure;
        } finally {
            try {
                client.release(discard);
            } catch(error){
                if(!failure){
                    throw Error(
                        "REMINDER_SCOPE_CLIENT_RELEASE_FAILED",
                        {cause:error}
                    );
                }
            }
        }
    };
}

function createProductionTrustedScopeProvider({
    dedicatedPool
}={}){
    return createTrustedScopeProvider({
        dedicatedPool,
        expectedDatabase:DATABASE,
        assertDatabaseIdentity:
            assertProductionSchedulerDatabaseIdentity
    });
}

module.exports=Object.freeze({
    createTrustedScopeProvider,
    createProductionTrustedScopeProvider
});