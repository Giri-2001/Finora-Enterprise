"use strict";

const {
    deploymentApproved,
    createProductionReminderRuntime
}=require(
    "./paisaruleNotificationReminderProductionRuntime.T7.cjs"
);

const {
    createProductionTrustedScopeProvider
}=require(
    "./paisaruleNotificationTrustedScopeProvider.T7.cjs"
);

const URL_ENV=
    "PAISARULE_NOTIFICATION_REMINDER_DATABASE_URL";

const LOGIN=
    "paisarule_notification_scheduler_login";

const INTERVAL_MS=60000;

function dedicatedConnectionString(env) {
    const value=env[URL_ENV];

    if(
        typeof value!=="string" ||
        !value ||
        value.trim()!==value ||
        value===env.DATABASE_URL
    ){
        throw Error("REMINDER_DEDICATED_DATABASE_URL_REQUIRED");
    }

    let parsed;

    try {
        parsed=new URL(value);
    } catch {
        throw Error("REMINDER_DEDICATED_DATABASE_URL_INVALID");
    }

    let user;

    try {
        user=decodeURIComponent(parsed.username);
    } catch {
        throw Error("REMINDER_DEDICATED_DATABASE_URL_INVALID");
    }

    if(
        !["postgres:","postgresql:"].includes(parsed.protocol) ||
        user!==LOGIN ||
        !parsed.password ||
        parsed.pathname!=="/railway" ||
        !parsed.hostname.endsWith(".railway.internal") ||
        ![ "", "5432" ].includes(parsed.port) ||
        parsed.search ||
        parsed.hash
    ){
        throw Error("REMINDER_DEDICATED_DATABASE_URL_INVALID");
    }

    return value;
}

function createReminderServerLifecycle({
    createPool,
    env=process.env,
    schedule=setTimeout,
    cancel=clearTimeout,
    log=()=>{}
}={}){
    if(
        typeof createPool!=="function" ||
        typeof schedule!=="function" ||
        typeof cancel!=="function" ||
        typeof log!=="function"
    ){
        throw Error("REMINDER_LIFECYCLE_DEPENDENCIES_REQUIRED");
    }

    let state="IDLE";
    let pool=null;
    let runtime=null;
    let timer=null;
    let inFlight=null;
    let stopPromise=null;

    function safeLog(code){
        try {
            log(code);
        } catch {
            // Logging cannot alter scheduler state.
        }
    }

    function queue(delay){
        if(state!=="RUNNING" || timer!==null){
            return;
        }

        timer=schedule(tick,delay);

        if(
            timer &&
            typeof timer.unref==="function"
        ){
            timer.unref();
        }
    }

    function tick(){
        timer=null;

        if(state!=="RUNNING"){
            return;
        }

        if(!deploymentApproved(env)){
            safeLog("REMINDER_SCHEDULER_GATE_REVOKED");

            void stop().catch(()=>{
                safeLog("REMINDER_SCHEDULER_STOP_FAILED");
            });

            return;
        }

        if(inFlight!==null){
            return;
        }

        const job=Promise.resolve()
            .then(()=>{
                if(
                    state!=="RUNNING" ||
                    !deploymentApproved(env)
                ){
                    return;
                }

                return runtime.runBatch();
            })
            .catch(()=>{
                safeLog("REMINDER_SCHEDULER_BATCH_FAILED");
            })
            .finally(()=>{
                if(inFlight===job){
                    inFlight=null;
                }

                if(state==="RUNNING"){
                    queue(INTERVAL_MS);
                }
            });

        inFlight=job;
    }

    function start(){
        if(state==="RUNNING"){
            return true;
        }

        if(state!=="IDLE"){
            return false;
        }

        if(!deploymentApproved(env)){
            return false;
        }

        const connectionString=
            dedicatedConnectionString(env);

        try {
            pool=createPool({
                connectionString,
                max:2,
                connectionTimeoutMillis:4000,
                idleTimeoutMillis:10000,
                query_timeout:30000,
                application_name:
                    "paisarule-notification-reminder-scheduler"
            });

            if(
                !pool ||
                typeof pool.connect!=="function" ||
                typeof pool.end!=="function" ||
                typeof pool.on!=="function"
            ){
                throw Error("REMINDER_DEDICATED_POOL_INVALID");
            }

            pool.on("error",()=>{
                safeLog("REMINDER_DEDICATED_POOL_ERROR");
            });

            const loadTrustedScopes=
                createProductionTrustedScopeProvider({
                    dedicatedPool:pool
                });

            runtime=createProductionReminderRuntime({
                dedicatedPool:pool,
                loadTrustedScopes,
                env
            });

            if(
                !runtime ||
                runtime.enabled!==true ||
                typeof runtime.runBatch!=="function"
            ){
                throw Error("REMINDER_PRODUCTION_RUNTIME_INVALID");
            }

            state="RUNNING";

            queue(0);

            safeLog("REMINDER_SCHEDULER_STARTED");

            return true;
        } catch {
            void stop().catch(()=>{
                safeLog("REMINDER_SCHEDULER_STOP_FAILED");
            });

            throw Error("REMINDER_SCHEDULER_START_FAILED");
        }
    }

    function stop(){
        if(stopPromise!==null){
            return stopPromise;
        }

        state="STOPPING";

        const pending=inFlight;

        stopPromise=Promise.resolve()
            .then(async()=>{
                if(timer!==null){
                    const handle=timer;
                    timer=null;
                    cancel(handle);
                }

                if(pending!==null){
                    await pending;
                }

                if(
                    pool &&
                    typeof pool.end==="function"
                ){
                    await pool.end();
                }

                state="STOPPED";

                safeLog("REMINDER_SCHEDULER_STOPPED");
            })
            .catch(()=>{
                state="STOP_FAILED";

                throw Error("REMINDER_SCHEDULER_STOP_FAILED");
            });

        return stopPromise;
    }

    return Object.freeze({
        start,
        stop,
        getState:()=>state
    });
}

module.exports=Object.freeze({
    URL_ENV,
    INTERVAL_MS,
    createReminderServerLifecycle
});