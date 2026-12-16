"use strict";

const assert=require("node:assert/strict");
const path=require("node:path");
const net=require("node:net");
const {spawn}=require("node:child_process");

const candidate=path.resolve(
    __dirname,
    "../server.R119.candidate.js"
);

async function freePort(){

    const socket=net.createServer();

    await new Promise((resolve,reject)=>{

        socket.once("error",reject);

        socket.listen(0,"127.0.0.1",resolve);
    });

    const port=socket.address().port;

    await new Promise(resolve=>
        socket.close(resolve)
    );

    return port;
}

async function main(){

    const port=await freePort();

    // Explicit environment allowlist.
    // No inherited Railway, database or API secrets.

    const env={

        PATH:process.env.PATH || "",

        SystemRoot:process.env.SystemRoot || "",

        WINDIR:process.env.WINDIR || "",

        TEMP:process.env.TEMP || "",

        TMP:process.env.TMP || "",

        HOST:"127.0.0.1",

        PORT:String(port),

        NODE_ENV:"test",

        PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED:"0"
    };

    assert.equal(env.DATABASE_URL,undefined);

    assert.equal(env.RAILWAY_PROJECT_ID,undefined);

    assert.equal(env.PAISARULE_RESEND_API_KEY,undefined);

    console.log(
        "PASS: Child environment contains no production credentials"
    );

    const child=spawn(
        process.execPath,
        [candidate],
        {

            cwd:path.dirname(candidate),

            env,

            windowsHide:true,

            stdio:["ignore","pipe","pipe"]
        }
    );

    let stdout="";
    let exited=false;
    let exitCode=null;
    let spawnFailed=false;

    child.on("error",()=>{

        spawnFailed=true;
    });

    const exit=new Promise(resolve=>{

        child.once("close",code=>{

            exited=true;

            exitCode=code;

            resolve();
        });
    });

    child.stdout.on("data",chunk=>{

        stdout+=chunk.toString("utf8");

        if(stdout.length>65536){

            stdout=stdout.slice(-32768);
        }
    });

    // Consume stderr without logging potential secrets.
    child.stderr.on("data",()=>{});

    const delay=ms=>
        new Promise(resolve=>setTimeout(resolve,ms));

    try{

        const started=performance.now();

        while(!stdout.includes("DATABASE=NOT_CONFIGURED")){

            if(exited || spawnFailed){

                throw Error(
                    "CANDIDATE_EXITED_BEFORE_READY"
                );
            }

            if(performance.now()-started>10000){

                throw Error("SERVER_BOOT_TIMEOUT");
            }

            await delay(50);
        }

        console.log(
            "SERVER_BOOT_MS="+
            Math.round(performance.now()-started)
        );

        assert.ok(
            stdout.includes("HOST=127.0.0.1")
        );

        assert.ok(
            stdout.includes("PORT="+port)
        );

        console.log(
            "PASS: Actual API candidate booted"
        );

        console.log(
            "PASS: Loopback only and database not configured"
        );

        const base="http://127.0.0.1:"+port;

        const routes=[

            [
                "POST",
                "/owner/auth/remote-logout/send"
            ],

            [
                "POST",
                "/owner/auth/remote-logout/verify"
            ],

            [
                "GET",
                "/owner/auth/session/events"
            ]
        ];

        for(const [method,route] of routes){

            const response=await fetch(base+route,{

                method,

                redirect:"error",

                signal:AbortSignal.timeout(5000),

                headers:{

                    connection:"close"
                }
            });

            assert.equal(
                response.status,
                404,
                route
            );

            const body=await response.json();

            assert.equal(body.success,false);

            assert.equal(body.status,"NOT_FOUND");

            console.log(
                "PASS: Disabled route HTTP 404 "+route
            );
        }

        assert.equal(exited,false);

        assert.equal(
            stdout.includes("REMOTE_LOGOUT_LISTENER=READY"),
            false
        );

        console.log(
            "PASS: Disabled remote listener never started"
        );

        console.log(
            "ACTUAL_DISABLED_SERVER_BOOT=PASS"
        );

    }finally{

        // Windows process termination is not equivalent
        // to a real Linux SIGTERM graceful shutdown.

        if(!exited){

            child.kill();
        }

        await exit;

        console.log(
            "TEST_CHILD_PROCESS_CLOSED="+exited
        );
    }

    assert.equal(exited,true);

    console.log(
        "ACTUAL_SERVER_BOOT_VALIDATION=PASS"
    );
}

main().catch(error=>{

    console.log(
        "ACTUAL_SERVER_BOOT_VALIDATION=FAIL"
    );

    console.log(
        "ERROR_TYPE="+error.name
    );

    if(error.name==="AssertionError"){

        for(const key of ["expected","actual"]){

            if(
                typeof error[key]==="number" ||
                typeof error[key]==="boolean"
            ){

                console.log(
                    "ASSERT_"+key.toUpperCase()+
                    "="+error[key]
                );
            }
        }
    }

    process.exitCode=1;
});