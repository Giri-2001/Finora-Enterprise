"use strict";

const fs=require("node:fs");

const assert=require("node:assert/strict");

const {randomUUID}=require("node:crypto");

const {Client}=require("pg");

const {

    CHANNEL,

    createSessionEventHub,

    createPostgresSessionListener

}=require("./remoteLogoutEvents.R97.js");

const {

    createEventReconnectSupervisor

}=require("./remoteLogoutReconnect.R98.js");

const DB=
    "paisarule_remote_logout_staging_r92_c0d1c679b3ef";

async function waitFor(predicate,timeout=5000){

    const deadline=performance.now()+timeout;

    while(performance.now()<deadline){

        if(predicate()){

            return;
        }

        await new Promise(
            resolve=>setTimeout(resolve,20)
        );
    }

    assert.fail("ACTUAL_EVENT_WAIT_TIMEOUT");
}

async function main(){

    const credentials=JSON.parse(
        fs.readFileSync(0,"utf8")
    );

    const config={

        host:"127.0.0.1",

        port:55442,

        database:DB,

        user:"postgres",

        password:credentials.password,

        ssl:false,

        connectionTimeoutMillis:5000,

        statement_timeout:5000,

        keepAlive:true
    };

    credentials.password="";

    async function guard(client){

        const result=await client.query(`

            SELECT

                current_database() AS db,

                host(inet_server_addr()) AS host,

                inet_server_port() AS port,

                current_setting(
                    'server_version_num'
                ) AS version

        `);

        const row=result.rows[0];

        assert.equal(row.db,DB);

        assert.equal(row.host,"127.0.0.1");

        assert.equal(Number(row.port),55442);

        assert.equal(

            Math.floor(Number(row.version)/10000),

            18
        );
    }

    async function newClient(){

        const client=new Client(config);

        // Prevent unhandled connection errors.
        // R97 also attaches its own failure handler.

        client.on("error",()=>{});

        try{

            await client.connect();

            return client;

        }catch(error){

            await client.end().catch(()=>{});

            throw error;
        }
    }

    const hub=createSessionEventHub();

    let connectionCount=0;

    let currentListenerPid=null;

    const listener=createPostgresSessionListener({

        hub,

        assertDatabaseIdentity:guard,

        async connect(){

            const client=await newClient();

            try{

                await guard(client);

                const result=await client.query(

                    "SELECT pg_backend_pid() AS pid"
                );

                currentListenerPid=
                    result.rows[0].pid;

                connectionCount++;

                return client;

            }catch(error){

                await client.end().catch(()=>{});

                throw error;
            }
        }
    });

    const supervisor=createEventReconnectSupervisor({

        listener,

        hub,

        checkIntervalMs:250,

        minimumRetryMs:250,

        maximumRetryMs:2000
    });

    let sender=null;

    let senderTransaction=false;

    async function notify(sessionId){

        await sender.query(

            "SELECT pg_notify($1,$2)",

            [

                CHANNEL,

                JSON.stringify({

                    sessionId,

                    reason:"VERIFIED_REMOTE_LOGOUT"
                })
            ]
        );
    }

    try{

        sender=await newClient();

        await guard(sender);

        console.log(
            "PASS: Exact isolated PostgreSQL 18 database"
        );

        console.log(
            "[55%] START ACTUAL DEDICATED LISTENER"
        );

        assert.equal(

            await supervisor.start(),

            true
        );

        assert.equal(connectionCount,1);

        assert.equal(hub.status().ready,true);

        console.log(
            "PASS: Actual PostgreSQL LISTEN established"
        );

        const oldSession=randomUUID();

        const unrelatedSession=randomUUID();

        const oldEvents=[];

        const otherEvents=[];

        hub.subscribe(

            oldSession,

            event=>oldEvents.push(event)
        );

        hub.subscribe(

            unrelatedSession,

            event=>otherEvents.push(event)
        );

        console.log(
            "[60%] TEST TRANSACTION ROLLBACK"
        );

        await sender.query("BEGIN");

        senderTransaction=true;

        await notify(oldSession);

        await sender.query("ROLLBACK");

        senderTransaction=false;

        await new Promise(
            resolve=>setTimeout(resolve,150)
        );

        assert.equal(oldEvents.length,0);

        assert.equal(otherEvents.length,0);

        console.log(
            "PASS: Rolled-back notification not delivered"
        );

        console.log(
            "[65%] TEST COMMITTED SESSION EVENT"
        );

        await sender.query("BEGIN");

        senderTransaction=true;

        await notify(oldSession);

        await new Promise(
            resolve=>setTimeout(resolve,150)
        );

        assert.equal(oldEvents.length,0);

        const start=performance.now();

        await sender.query("COMMIT");

        senderTransaction=false;

        await waitFor(
            ()=>oldEvents.length===1
        );

        const elapsed=Math.round(

            performance.now()-start
        );

        assert.deepEqual(oldEvents,[{

            type:"SESSION_REVOKED",

            reason:"VERIFIED_REMOTE_LOGOUT"
        }]);

        assert.equal(otherEvents.length,0);

        console.log(
            "PASS: No event before transaction commit"
        );

        console.log(
            "PASS: Correct session received committed event"
        );

        console.log(
            "PASS: Unrelated session unaffected"
        );

        console.log(
            "LOCAL_COMMIT_TO_EVENT_MS="+elapsed
        );

        await notify(oldSession);

        await new Promise(
            resolve=>setTimeout(resolve,150)
        );

        assert.equal(oldEvents.length,1);

        console.log(
            "PASS: Duplicate event ignored"
        );

        console.log(
            "[70%] FORCE DEDICATED LISTENER DISCONNECT"
        );

        const previousPid=currentListenerPid;

        // Only terminate the exact dedicated connection
        // created by this runner in the isolated database.

        const killed=await sender.query(`

            SELECT pg_terminate_backend(pid)
                AS terminated

            FROM pg_stat_activity

            WHERE pid=$1

              AND datname=current_database()

              AND usename=current_user

              AND pid<>pg_backend_pid()

        `,[previousPid]);

        assert.equal(killed.rowCount,1);

        assert.equal(
            killed.rows[0].terminated,
            true
        );

        await waitFor(
            ()=>otherEvents.length===1
        );

        assert.deepEqual(otherEvents,[{

            type:"SESSION_REVALIDATION_REQUIRED"
        }]);

        console.log(
            "PASS: Listener failure invalidates subscriptions"
        );

        console.log(
            "[75%] VERIFY AUTOMATIC RECONNECT"
        );

        const reconnectStart=performance.now();

        await waitFor(

            ()=>connectionCount>=2 &&

                supervisor.status().ready===true
        );

        assert.notEqual(

            currentListenerPid,

            previousPid
        );

        const reconnectMs=Math.round(

            performance.now()-reconnectStart
        );

        console.log(
            "PASS: Fresh dedicated connection established"
        );

        console.log(
            "LOCAL_RECONNECT_WAIT_MS="+reconnectMs
        );

        assert.equal(

            hub.status().subscribers,

            0
        );

        console.log(
            "PASS: Old subscriptions not silently restored"
        );

        console.log(
            "[80%] TEST POST-RECONNECT EVENT DELIVERY"
        );

        // Internal synthetic subscriber.
        // Production must first authenticate
        // and revalidate the actual device session.

        const freshSession=randomUUID();

        const freshEvents=[];

        hub.subscribe(

            freshSession,

            event=>freshEvents.push(event)
        );

        await notify(freshSession);

        await waitFor(
            ()=>freshEvents.length===1
        );

        assert.equal(

            freshEvents[0].type,

            "SESSION_REVOKED"
        );

        console.log(
            "PASS: Notification delivery after reconnect"
        );

        console.log(
            "[85%] VERIFY GRACEFUL SHUTDOWN"
        );

        await supervisor.stop();

        assert.equal(
            supervisor.status().running,
            false
        );

        assert.equal(
            hub.status().ready,
            false
        );

        assert.equal(
            hub.status().subscribers,
            0
        );

        console.log(
            "PASS: Listener and subscribers released"
        );

        console.log(
            "ACTUAL_REALTIME_EVENT_TEST=PASS"
        );

    }finally{

        try{

            await supervisor.stop();

        }finally{

            if(sender){

                if(senderTransaction){

                    await sender.query("ROLLBACK")
                        .catch(()=>{});
                }

                await sender.end().catch(()=>{});
            }

            config.password="";
        }
    }
}

main().catch(error=>{

    console.log(
        "ACTUAL_REALTIME_EVENT_TEST=FAIL"
    );

    console.log(
        "ERROR_CODE="+
        (error.code || "TEST_FAILED")
    );

    console.log(
        "ERROR_TYPE="+error.name
    );

    if(error.name==="AssertionError"){

        console.log(

            "ASSERTION_LINE="+

            String(error.stack || "")

                .split("\n")

                .find(line=>

                    line.includes(

                        "remoteLogoutActualEvents.R98.cjs:"
                    )
                )
        );
    }

    process.exitCode=1;
});