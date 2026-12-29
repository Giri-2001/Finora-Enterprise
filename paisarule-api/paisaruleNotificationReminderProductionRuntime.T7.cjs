"use strict";

const {
    LOGIN,
    createProductionCloudReminderScheduler
}=require(
    "./paisaruleNotificationSchedulerTransaction.T7.cjs"
);

const DATABASE="railway";

const DEPLOYMENT=Object.freeze({
    RAILWAY_PROJECT_ID:
        "f8882895-93dd-41c1-abda-e3a72b66ec75",

    RAILWAY_ENVIRONMENT_ID:
        "f321e654-92cc-437a-9781-241e4a994b45",

    RAILWAY_SERVICE_ID:
        "02f67f89-0d21-42aa-a24f-c54495ba32b2"
});

const RELEASE_FLAG=
    "PAISARULE_NOTIFICATION_REMINDER_RELEASE_APPROVED";

const ENABLE_FLAG=
    "PAISARULE_NOTIFICATION_REMINDER_SCHEDULER_ENABLED";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const ZERO="00000000-0000-0000-0000-000000000000";

function deploymentApproved(env){
    return Boolean(
        env &&
        Object.entries(DEPLOYMENT).every(
            ([key,value])=>env[key]===value
        ) &&
        env[RELEASE_FLAG]==="1" &&
        env[ENABLE_FLAG]==="1"
    );
}

async function assertProductionSchedulerDatabaseIdentity(client){
    if(!client || typeof client.query!=="function"){
        throw Error("PRODUCTION_REMINDER_CLIENT_REQUIRED");
    }

    const result=await client.query(`
        /* T7_PRODUCTION_SCHEDULER_IDENTITY */
        SELECT
            current_database()::text AS db,
            session_user::text AS session_role,
            current_user::text AS role,
            r.rolcanlogin,
            r.rolsuper,
            r.rolbypassrls,
            r.rolinherit,
            r.rolcreatedb,
            r.rolcreaterole,
            r.rolreplication
        FROM pg_catalog.pg_roles r
        WHERE r.rolname=current_user
    `);

    const row=result?.rows?.[0];

    if(
        result?.rowCount!==1 ||
        !Array.isArray(result.rows) ||
        result.rows.length!==1 ||
        row?.db!==DATABASE ||
        row.session_role!==LOGIN ||
        row.role!==LOGIN ||
        row.rolcanlogin!==true ||
        row.rolsuper!==false ||
        row.rolbypassrls!==false ||
        row.rolinherit!==false ||
        row.rolcreatedb!==false ||
        row.rolcreaterole!==false ||
        row.rolreplication!==false
    ){
        throw Error(
            "PRODUCTION_REMINDER_DATABASE_IDENTITY_DENIED"
        );
    }
}

function validateTrustedScopes(input){
    if(!Array.isArray(input)){
        throw Error("REMINDER_TRUSTED_SCOPE_LIST_REQUIRED");
    }

    const identities=new Set();
    const result=[];

    for(const scope of input){
        const keys=[
            scope?.ownerId,
            scope?.businessId,
            scope?.branchId
        ];

        if(!keys.every(value=>
            typeof value==="string" &&
            UUID.test(value) &&
            value!==ZERO
        )){
            throw Error("REMINDER_TRUSTED_SCOPE_INVALID");
        }

        const identity=keys.join("|");

        if(identities.has(identity)){
            throw Error("REMINDER_TRUSTED_SCOPE_DUPLICATE");
        }

        identities.add(identity);

        result.push(Object.freeze({
            ownerId:keys[0],
            businessId:keys[1],
            branchId:keys[2]
        }));
    }

    return Object.freeze(result);
}

function createProductionReminderRuntime({
    dedicatedPool,
    loadTrustedScopes,
    env=process.env
}={}){
    const enabled=deploymentApproved(env);

    if(!enabled){
        return Object.freeze({
            enabled:false,

            async runBatch(){
                if(arguments.length!==0){
                    throw Error("REMINDER_EXTERNAL_SCOPE_DENIED");
                }

                return Object.freeze({
                    status:"DISABLED",
                    attempted:0
                });
            }
        });
    }

    if(
        !dedicatedPool ||
        typeof dedicatedPool.connect!=="function" ||
        typeof loadTrustedScopes!=="function"
    ){
        throw Error("PRODUCTION_REMINDER_DEPENDENCIES_REQUIRED");
    }

    const scheduler=createProductionCloudReminderScheduler({
        pool:dedicatedPool,
        expectedDatabase:DATABASE,
        assertDatabaseIdentity:
            assertProductionSchedulerDatabaseIdentity,
        assertScopeEligibility:
            require("./paisaruleNotificationScopeRevalidation.T7.cjs")
                .assertTrustedReminderScopeEligibility,
        assertScopeCommitLock:
            require("./paisaruleNotificationScopeCommitLock.T7.cjs")
                .assertTrustedReminderScopeCommitLock
    });

    let inFlight=null;

    async function executeBatch(){
        // No scope is accepted from a request or trigger.
        // All scopes come from the trusted internal authority.
        const scopes=validateTrustedScopes(
            await loadTrustedScopes()
        );

        let completed=0;
        let outsideWindow=0;
        let duplicate=0;
        let failed=0;
        let queued=0;
        let skipped=0;

        for(const scope of scopes){
            try {
                const result=await scheduler.run(scope);

                if(result?.status==="OUTSIDE_MORNING_WINDOW"){
                    outsideWindow++;
                } else if(
                    result?.status==="DAILY_BATCH_ALREADY_EXISTS"
                ){
                    duplicate++;
                } else if(
                    result?.status==="DAILY_BATCH_COMPLETE" &&
                    Number.isSafeInteger(result.queued) &&
                    Number.isSafeInteger(result.skipped) &&
                    result.queued>=0 &&
                    result.skipped>=0
                ){
                    completed++;
                    queued+=result.queued;
                    skipped+=result.skipped;
                } else {
                    failed++;
                }
            } catch {
                // Do not expose tenant identifiers or credentials.
                // Other authorized tenants remain independent.
                failed++;
            }
        }

        return Object.freeze({
            status:failed===0
                ? "COMPLETE"
                : "PARTIAL_FAILURE",

            attempted:scopes.length,
            completed,
            outsideWindow,
            duplicate,
            failed,
            queued,
            skipped
        });
    }

    function runBatch(){
        if(arguments.length!==0){
            return Promise.reject(
                Error("REMINDER_EXTERNAL_SCOPE_DENIED")
            );
        }

        if(!deploymentApproved(env)){
            return Promise.resolve(Object.freeze({
                status:"DISABLED",
                attempted:0
            }));
        }

        if(inFlight){
            return inFlight;
        }

        const task=executeBatch();

        inFlight=task;

        const clear=()=>{
            if(inFlight===task){
                inFlight=null;
            }
        };

        task.then(clear,clear);

        return task;
    }

    return Object.freeze({
        enabled:true,
        runBatch
    });
}

module.exports=Object.freeze({
    DATABASE,
    DEPLOYMENT,
    RELEASE_FLAG,
    ENABLE_FLAG,
    deploymentApproved,
    assertProductionSchedulerDatabaseIdentity,
    validateTrustedScopes,
    createProductionReminderRuntime
});