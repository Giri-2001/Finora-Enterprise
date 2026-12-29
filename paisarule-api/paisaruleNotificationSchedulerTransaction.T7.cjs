"use strict";

const {
    authorize,
    createCloudReminderScheduler
}=require("./paisaruleNotificationReminderCloud.T7.cjs");

const LOGIN="paisarule_notification_scheduler_login";
const ROLE="paisarule_notification_scheduler";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function requireScope(scope){
    const keys=[
        scope?.ownerId,
        scope?.businessId,
        scope?.branchId
    ];

    if(!keys.every(value=>
        typeof value==="string" &&
        UUID.test(value) &&
        value!=="00000000-0000-0000-0000-000000000000"
    )){
        throw Error("REMINDER_TRANSACTION_SCOPE_DENIED");
    }

    return Object.freeze({
        ownerId:keys[0],
        businessId:keys[1],
        branchId:keys[2]
    });
}

function requireCommand(result,command){
    if(!result || result.command!==command){
        throw Error(
            "REMINDER_TRANSACTION_COMMAND_NOT_CONFIRMED_"+command
        );
    }
}

function requireOne(result){
    if(
        result?.rowCount!==1 ||
        !Array.isArray(result.rows) ||
        result.rows.length!==1
    ){
        throw Error("REMINDER_TRANSACTION_AUTHORITY_DENIED");
    }

    return result.rows[0];
}

function emptyScope(value){
    return value===null || value==="";
}

async function verifyLogin(client,expectedDatabase){
    const result=await client.query(`
        /* T7_SCHEDULER_LOGIN_AUTHORITY */
        SELECT
            current_database()::text AS database_name,
            session_user::text AS session_role,
            current_user::text AS active_role,
            r.rolcanlogin,
            r.rolsuper,
            r.rolbypassrls,
            r.rolinherit,
            r.rolcreatedb,
            r.rolcreaterole,
            r.rolreplication,
            current_setting(
                'paisarule.owner_id',true
            ) AS owner_id,
            current_setting(
                'paisarule.business_id',true
            ) AS business_id,
            current_setting(
                'paisarule.branch_id',true
            ) AS branch_id,
            pg_has_role(
                r.oid,
                'paisarule_api_login'::regrole,
                'MEMBER'
            ) AS api_login_member,
            pg_has_role(
                r.oid,
                'paisarule_api_runtime'::regrole,
                'MEMBER'
            ) AS api_runtime_member,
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
            ) AS scheduler_membership
        FROM pg_catalog.pg_roles r
        WHERE r.rolname=session_user
    `);

    const row=requireOne(result);

    if(
        row.database_name!==expectedDatabase ||
        row.session_role!==LOGIN ||
        row.active_role!==LOGIN ||
        row.rolcanlogin!==true ||
        row.rolsuper!==false ||
        row.rolbypassrls!==false ||
        row.rolinherit!==false ||
        row.rolcreatedb!==false ||
        row.rolcreaterole!==false ||
        row.rolreplication!==false ||
        row.api_login_member!==false ||
        row.api_runtime_member!==false ||
        row.membership_count!==1 ||
        row.scheduler_membership!==true ||
        !emptyScope(row.owner_id) ||
        !emptyScope(row.business_id) ||
        !emptyScope(row.branch_id)
    ){
        throw Error("REMINDER_DEDICATED_LOGIN_DENIED");
    }
}

async function bindScope(client,scope){
    const result=await client.query(`
        /* T7_SCHEDULER_SCOPE_BINDING */
        SELECT
            set_config(
                'paisarule.owner_id',$1,true
            ) AS owner_id,
            set_config(
                'paisarule.business_id',$2,true
            ) AS business_id,
            set_config(
                'paisarule.branch_id',$3,true
            ) AS branch_id
    `,[
        scope.ownerId,
        scope.businessId,
        scope.branchId
    ]);

    const row=requireOne(result);

    if(
        row.owner_id!==scope.ownerId ||
        row.business_id!==scope.businessId ||
        row.branch_id!==scope.branchId
    ){
        throw Error("REMINDER_TRANSACTION_SCOPE_BINDING_DENIED");
    }
}

function createSchedulerTransaction({
    pool,
    expectedDatabase,
    assertDatabaseIdentity,
    assertScopeEligibility=null,
    assertScopeCommitLock=null
}={}){
    if(
        !pool ||
        typeof pool.connect!=="function" ||
        typeof expectedDatabase!=="string" ||
        expectedDatabase.trim()!==expectedDatabase ||
        expectedDatabase.length===0 ||
        typeof assertDatabaseIdentity!=="function"
    ){
        throw Error("REMINDER_TRANSACTION_DEPENDENCIES_REQUIRED");
    }

    if(
        assertScopeEligibility!==null &&
        typeof assertScopeEligibility!=="function"
    ){
        throw Error("REMINDER_SCOPE_ELIGIBILITY_DEPENDENCY_INVALID");
    }

    if(
        assertScopeCommitLock!==null &&
        (
            typeof assertScopeCommitLock!=="function" ||
            typeof assertScopeEligibility!=="function"
        )
    ){
        throw Error("REMINDER_SCOPE_COMMIT_LOCK_DEPENDENCY_INVALID");
    }

    return async function withTransaction(scope,work){
        const tenant=requireScope(scope);

        if(typeof work!=="function"){
            throw Error("REMINDER_TRANSACTION_CALLBACK_REQUIRED");
        }

        const client=await pool.connect();

        if(!client || typeof client.release!=="function"){
            throw Error("REMINDER_DATABASE_CLIENT_REQUIRED");
        }

        let transaction=false;
        let committed=false;
        let discard=false;
        let failure=null;

        try {
            if(typeof client.query!=="function"){
                throw Error("REMINDER_DATABASE_CLIENT_REQUIRED");
            }

            transaction=true;

            requireCommand(
                await client.query("BEGIN"),
                "BEGIN"
            );

            requireCommand(
                await client.query(
                    "SET LOCAL search_path TO pg_catalog, public"
                ),
                "SET"
            );

            requireCommand(
                await client.query(
                    "SET LOCAL statement_timeout TO '30s'"
                ),
                "SET"
            );

            requireCommand(
                await client.query(
                    "SET LOCAL lock_timeout TO '3s'"
                ),
                "SET"
            );

            await verifyLogin(client,expectedDatabase);

            // Must inspect the same checked-out client.
            // The deployment composition owns database identity.
            await assertDatabaseIdentity(client);

            await verifyLogin(client,expectedDatabase);

            // Revalidate while still using the dedicated login.
            if(assertScopeEligibility!==null){
                if(await assertScopeEligibility(client,tenant)!==true){
                    throw Error("REMINDER_SCOPE_ELIGIBILITY_UNCONFIRMED");
                }

                await verifyLogin(client,expectedDatabase);
            }

            requireCommand(
                await client.query(
                    "SET LOCAL ROLE paisarule_notification_scheduler"
                ),
                "SET"
            );

            await bindScope(client,tenant);

            // Reuse the original actual application authority.
            await authorize(client,tenant);

            const output=await work(client);

            // Detect callback role or tenant changes before COMMIT.
            await authorize(client,tenant);

            // The restricted scheduler role cannot discover scopes.
            // Return to the dedicated login before revalidation.
            if(assertScopeEligibility!==null){
                requireCommand(
                    await client.query("RESET ROLE"),
                    "RESET"
                );

                await assertDatabaseIdentity(client);

                if(await assertScopeEligibility(client,tenant)!==true){
                    throw Error("REMINDER_SCOPE_ELIGIBILITY_UNCONFIRMED");
                }
            }

            // Hold eligibility row locks on this transaction until COMMIT.
            if(assertScopeCommitLock!==null){
                if(await assertScopeCommitLock(client,tenant)!==true){
                    throw Error("REMINDER_SCOPE_COMMIT_LOCK_UNCONFIRMED");
                }
            }

            let commitResult;

            try {
                commitResult=await client.query("COMMIT");
            } catch(error){
                throw Error(
                    "REMINDER_COMMIT_OUTCOME_UNKNOWN",
                    {cause:error}
                );
            }

            requireCommand(commitResult,"COMMIT");

            transaction=false;
            committed=true;

            return output;
        } catch(error){
            failure=error;
            discard=true;

            if(transaction){
                try {
                    requireCommand(
                        await client.query("ROLLBACK"),
                        "ROLLBACK"
                    );

                    transaction=false;
                } catch(rollbackError){
                    failure=new AggregateError(
                        [error,rollbackError],
                        "REMINDER_TRANSACTION_ROLLBACK_UNCONFIRMED"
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
                        committed
                        ? "REMINDER_COMMITTED_RELEASE_FAILED"
                        : "REMINDER_CLIENT_RELEASE_FAILED",
                        {cause:error}
                    );
                }
            }
        }
    };
}

function createProductionCloudReminderScheduler(options){
    return createCloudReminderScheduler({
        withTransaction:createSchedulerTransaction(options)
    });
}

module.exports=Object.freeze({
    LOGIN,
    ROLE,
    createSchedulerTransaction,
    createProductionCloudReminderScheduler
});