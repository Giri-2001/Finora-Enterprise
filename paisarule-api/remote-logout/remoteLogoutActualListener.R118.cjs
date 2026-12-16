"use strict";

const fs=require("node:fs");
const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const {Client}=require("pg");

const {
    createDedicatedRemoteListener
}=require("./remoteLogoutDedicatedListener.R117.js");

const {
    createSessionEventHub,
    createPostgresSessionListener
}=require("./remoteLogoutEvents.R97.js");

const {
    createEventReconnectSupervisor
}=require("./remoteLogoutReconnect.R98.js");

const DB=
    "paisarule_remote_logout_staging_r92_c0d1c679b3ef";

const CHANNEL=
    "paisarule_owner_session_revoked_v1";

const delay=ms=>
    new Promise(resolve=>setTimeout(resolve,ms));

async function waitFor(predicate,timeout=5000){

    const start=performance.now();

    while(!predicate()){

        if(performance.now()-start>timeout){

            throw Error("R118_EVENT_TIMEOUT");
        }

        await delay(10);
    }
}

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

    return true;
}

async function main(){

    const input=JSON.parse(
        fs.readFileSync(0,"utf8")
    );

    const url=new URL(
        "postgresql://postgres@127.0.0.1:55442/"+DB
    );

    url.password=input.password;

    input.password="";

    const connectionString=url.toString();

    url.password="";

    const connect=createDedicatedRemoteListener({

        connectionString,

        ssl:false
    });

    const sender=new Client({

        connectionString,

        ssl:false,

        connectionTimeoutMillis:5000,

        statement_timeout:5000
    });

    sender.on("error",()=>{});

    const hub=createSessionEventHub();

    let listenerPid=null;

    const listener=createPostgresSessionListener({

        async connect(){

            const client=await connect();

            listenerPid=client.processID;

            return client;
        },

        assertDatabaseIdentity:guard,

        hub
    });

    const supervisor=createEventReconnectSupervisor({

        listener,

        hub
    });

    let inTransaction=false;

    try{

        await sender.connect();

        await guard(sender);

        console.log(
            "PASS: Actual isolated PostgreSQL identity"
        );

        assert.equal(
            await supervisor.start(),
            true
        );

        assert.equal(hub.status().ready,true);

        assert.ok(Number.isInteger(listenerPid));

        assert.notEqual(
            listenerPid,
            sender.processID
        );

        console.log(
            "PASS: Actual dedicated PostgreSQL connection"
        );

        console.log(
            "PASS: Listener uses separate database backend"
        );

        const sessionId=randomUUID();

        const unrelatedId=randomUUID();

        const events=[];

        const unrelatedEvents=[];

        hub.subscribe(
            sessionId,
            event=>events.push(event)
        );

        hub.subscribe(
            unrelatedId,
            event=>unrelatedEvents.push(event)
        );

        const payload=JSON.stringify({

            sessionId,

            reason:"VERIFIED_REMOTE_LOGOUT"
        });

        console.log(
            "[65%] TRANSACTION ROLLBACK PROTECTION"
        );

        await sender.query("BEGIN");

        inTransaction=true;

        await sender.query(
            "SELECT pg_notify($1,$2)",
            [CHANNEL,payload]
        );

        await sender.query("ROLLBACK");

        inTransaction=false;

        await delay(200);

        assert.equal(events.length,0);

        assert.equal(unrelatedEvents.length,0);

        console.log(
            "PASS: Rolled-back notification not delivered"
        );

        console.log(
            "[75%] COMMITTED EVENT DELIVERY"
        );

        await sender.query("BEGIN");

        inTransaction=true;

        await sender.query(
            "SELECT pg_notify($1,$2)",
            [CHANNEL,payload]
        );

        const started=performance.now();

        await sender.query("COMMIT");

        inTransaction=false;

        await waitFor(()=>events.length===1);

        console.log(

            "R118_COMMIT_TO_EVENT_MS="+

            Math.round(
                performance.now()-started
            )
        );

        assert.equal(
            events[0].type,
            "SESSION_REVOKED"
        );

        assert.equal(
            events[0].reason,
            "VERIFIED_REMOTE_LOGOUT"
        );

        assert.equal(
            unrelatedEvents.length,
            0
        );

        console.log(
            "PASS: Exact session received committed event"
        );

        console.log(
            "PASS: Unrelated session unaffected"
        );

        await sender.query(
            "SELECT pg_notify($1,$2)",
            [CHANNEL,payload]
        );

        await delay(200);

        assert.equal(events.length,1);

        assert.equal(unrelatedEvents.length,0);

        console.log(
            "PASS: Duplicate notification ignored"
        );

        console.log(
            "[85%] ACTUAL LISTENER SHUTDOWN"
        );

        await supervisor.stop();

        assert.equal(hub.status().ready,false);

        assert.equal(hub.status().subscribers,0);

        await waitFor(()=>
            supervisor.status().ready===false
        );

        const result=await sender.query(`

            SELECT count(*)::int AS total

            FROM pg_catalog.pg_stat_activity

            WHERE pid=$1

        `,[listenerPid]);

        assert.equal(result.rows[0].total,0);

        console.log(
            "PASS: Dedicated PostgreSQL backend disconnected"
        );

        console.log(
            "PASS: All stream subscriptions released"
        );

        console.log(
            "ACTUAL_R117_LISTENER_VALIDATION=PASS"
        );

    }finally{

        if(inTransaction){

            await sender.query("ROLLBACK")
                .catch(()=>{});
        }

        try{

            await supervisor.stop();

        }finally{

            await sender.end().catch(()=>{});
        }
    }
}

main().catch(error=>{

    console.log(
        "ACTUAL_R117_LISTENER_VALIDATION=FAIL"
    );

    console.log(
        "ERROR_TYPE="+error.name
    );

    console.log(

        "ERROR_CODE="+

        (error.code || "TEST_FAILED")
    );

    if(error.name==="AssertionError"){

        for(const key of ["actual","expected"]){

            const value=error[key];

            if(

                typeof value==="number" ||

                typeof value==="boolean"

            ){

                console.log(

                    "ASSERT_"+key.toUpperCase()+

                    "="+value
                );
            }
        }

        console.log(

            "ASSERTION_LINE="+

            String(error.stack || "")
                .split("\n")
                .find(line=>

                    line.includes(
                        "remoteLogoutActualListener.R118.cjs:"
                    )
                )
        );
    }

    process.exitCode=1;
});