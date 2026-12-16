"use strict";

const fs=require("node:fs");

const http=require("node:http");

const assert=require("node:assert/strict");

const {
    randomBytes,
    createHash,
    createHmac
}=require("node:crypto");

const {Pool}=require("pg");

const {
    DOMAIN,
    HOST,
    ORIGIN,
    SEND,
    VERIFY,
    EVENTS
}=require("./remoteLogoutGatewayCore.R104.js");

const {
    createRemoteLogoutDatabaseGateway
}=require("./remoteLogoutGatewayHttp.R105.js");

const DB=
    "paisarule_remote_logout_staging_r92_c0d1c679b3ef";

function sha256(value){

    return createHash("sha256")
        .update(value)
        .digest("hex");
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

        Math.floor(
            Number(row.version)/10000
        ),

        18
    );
}

async function createServer(gateway){

    const server=http.createServer(async(req,res)=>{

        try{

            const verified=
                await gateway.authenticate(req);

            res.statusCode=verified?200:403;

            res.setHeader(
                "Content-Type",
                "application/json"
            );

            res.setHeader(
                "Cache-Control",
                "no-store"
            );

            res.end(JSON.stringify({

                success:Boolean(verified),

                trusted:

                    gateway.verifiedContext(req)
                        ?.trustedIngress===true

            }));

        }catch{

            res.statusCode=503;

            res.end(
                '{"success":false}'
            );
        }
    });

    await new Promise((resolve,reject)=>{

        server.once("error",reject);

        server.listen(

            0,

            "127.0.0.1",

            resolve
        );
    });

    return server;
}

async function closeServer(server){

    if(!server){
        return;
    }

    server.closeAllConnections();

    await new Promise(resolve=>

        server.close(resolve)
    );
}

function request(server,signed,changes={}){

    return new Promise((resolve,reject)=>{

        const body=

            Object.hasOwn(changes,"body")

                ?changes.body

                :signed.body;

        const headers={

            ...signed.headers,

            host:HOST,

            ...changes.headers
        };

        if(body!==undefined){

            headers["content-length"]=
                String(body.length);
        }

        const req=http.request({

            host:"127.0.0.1",

            port:server.address().port,

            path:signed.path,

            method:signed.method,

            headers,

            agent:false

        },res=>{

            let text="";

            res.setEncoding("utf8");

            res.on("data",chunk=>{

                text+=chunk;

                if(text.length>4096){

                    req.destroy(
                        Error("RESPONSE_TOO_LARGE")
                    );
                }
            });

            res.on("error",reject);

            res.on("end",()=>{

                try{

                    resolve({

                        status:res.statusCode,

                        body:JSON.parse(text)
                    });

                }catch(error){

                    reject(error);
                }
            });
        });

        req.on("error",reject);

        req.setTimeout(10000,()=>{

            req.destroy(
                Error("R106_HTTP_TIMEOUT")
            );
        });

        req.end(body);
    });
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

        max:4,

        connectionTimeoutMillis:5000,

        statement_timeout:5000
    };

    credentials.password="";

    const poolA=new Pool(config);

    const poolB=new Pool(config);

    poolA.on("error",()=>{});

    poolB.on("error",()=>{});

    const secret=randomBytes(32);

    let serverA=null;

    let serverB=null;

    let serverC=null;

    try{

        await guard(poolA);

        await guard(poolB);

        console.log(
            "PASS: Two independent isolated PostgreSQL pools"
        );

        const {

            createRemoteLogoutGatewaySigner

        }=await import(

            "./remoteLogoutGatewaySigner.R104.mjs"
        );

        const signer=

            await createRemoteLogoutGatewaySigner({

                secretHex:secret.toString("hex")
            });

        function makeGateway(pool){

            return createRemoteLogoutDatabaseGateway({

                secretHex:secret.toString("hex"),

                pool,

                assertDatabaseIdentity:guard
            });
        }

        const gatewayA=makeGateway(poolA);

        const gatewayB=makeGateway(poolB);

        serverA=await createServer(gatewayA);

        serverB=await createServer(gatewayB);

        async function signed(path){

            const stream=path===EVENTS;

            return signer.sign({

                path,

                verifiedClientIp:"192.0.2.106",

                body:stream

                    ?new Uint8Array()

                    :Buffer.from('{"test":true}'),

                authorization:stream

                    ?"Bearer "+"a".repeat(64)

                    :""
            });
        }

        console.log(
            "[55%] ACTUAL DATABASE NONCE ADMISSION"
        );

        for(const path of [SEND,VERIFY,EVENTS]){

            const req=await signed(path);

            const result=await request(
                serverA,req
            );

            assert.equal(

                result.status,

                200,

                "DATABASE_NONCE_ADMISSION_FAILED:"+path
            );

            assert.equal(result.body.trusted,true);

            const replay=await request(
                serverB,req
            );

            assert.equal(replay.status,403);

            console.log(

                "PASS: Database admission and replay rejection "+path
            );
        }

        console.log(
            "[60%] CONCURRENT CROSS INSTANCE REPLAY"
        );

        const concurrent=await signed(SEND);

        const started=performance.now();

        const results=await Promise.all([

            request(serverA,concurrent),

            request(serverB,concurrent)
        ]);

        assert.deepEqual(

            results.map(r=>r.status).sort(),

            [200,403]
        );

        console.log(
            "PASS: Exactly one concurrent request accepted"
        );

        console.log(

            "CROSS_INSTANCE_REPLAY_MS="+

            Math.round(
                performance.now()-started
            )
        );

        console.log(
            "[65%] VERIFY REPLAY SURVIVES GATEWAY RECREATION"
        );

        serverC=await createServer(

            makeGateway(poolB)
        );

        assert.equal(

            (
                await request(
                    serverC,concurrent
                )
            ).status,

            403
        );

        console.log(
            "PASS: Replay rejected by newly created gateway"
        );

        console.log(
            "[70%] VERIFY DATABASE CLOCK FRESHNESS"
        );

        const clock=await poolA.query(`

            SELECT floor(

                extract(
                    epoch FROM clock_timestamp()
                )

            )::bigint AS seconds

        `);

        const dbSeconds=Number(
            clock.rows[0].seconds
        );

        function signedAt(timestamp){

            const body=Buffer.from(
                '{"test":true}'
            );

            const nonce=randomBytes(16)
                .toString("hex");

            const ip="192.0.2.106";

            const time=String(timestamp);

            const canonical=JSON.stringify([

                DOMAIN,

                "POST",

                SEND,

                HOST,

                ORIGIN,

                "application/json",

                "application/json",

                ip,

                time,

                nonce,

                sha256(body),

                sha256("")
            ]);

            const signature=createHmac(

                "sha256",

                secret

            ).update(

                canonical,

                "utf8"

            ).digest("hex");

            return {

                method:"POST",

                path:SEND,

                body,

                headers:{

                    origin:ORIGIN,

                    accept:"application/json",

                    "content-type":
                        "application/json",

                    "x-paisarule-remote-auth-ip":
                        ip,

                    "x-paisarule-remote-auth-time":
                        time,

                    "x-paisarule-remote-auth-nonce":
                        nonce,

                    "x-paisarule-remote-auth-signature":
                        signature
                }
            };
        }

        assert.equal(

            (
                await request(

                    serverA,

                    signedAt(dbSeconds)
                )
            ).status,

            200
        );

        assert.equal(

            (
                await request(

                    serverA,

                    signedAt(dbSeconds-120)
                )
            ).status,

            403
        );

        assert.equal(

            (
                await request(

                    serverB,

                    signedAt(dbSeconds+120)
                )
            ).status,

            403
        );

        console.log(
            "PASS: Fresh database-clock signature accepted"
        );

        console.log(
            "PASS: Correctly signed stale request denied"
        );

        console.log(
            "PASS: Correctly signed future request denied"
        );

        console.log(
            "[75%] VERIFY TAMPERING DOES NOT CONSUME NONCE"
        );

        const original=await signed(VERIFY);

        assert.equal(

            (
                await request(

                    serverA,

                    original,

                    {
                        body:Buffer.from(
                            '{"test":false}'
                        )
                    }
                )
            ).status,

            403
        );

        assert.equal(

            (
                await request(
                    serverB,original
                )
            ).status,

            200
        );

        console.log(
            "PASS: Invalid body cannot consume valid nonce"
        );

        const event=await signed(EVENTS);

        assert.equal(

            (
                await request(

                    serverA,

                    event,

                    {
                        headers:{

                            authorization:

                                "Bearer "+
                                "b".repeat(64)
                        }
                    }
                )
            ).status,

            403
        );

        assert.equal(

            (
                await request(
                    serverB,event
                )
            ).status,

            200
        );

        console.log(
            "PASS: Invalid bearer cannot consume valid nonce"
        );

        console.log(
            "[80%] VERIFY DATABASE GUARD FAILURE"
        );

        const deniedGateway=

            createRemoteLogoutDatabaseGateway({

                secretHex:secret.toString("hex"),

                pool:poolA,

                async assertDatabaseIdentity(){

                    throw Error(
                        "SYNTHETIC_DATABASE_GUARD_FAILURE"
                    );
                }
            });

        const deniedServer=

            await createServer(
                deniedGateway
            );

        try{

            const fresh=await signed(SEND);

            assert.equal(

                (
                    await request(
                        deniedServer,fresh
                    )
                ).status,

                403
            );

            assert.equal(

                (
                    await request(
                        serverB,fresh
                    )
                ).status,

                200
            );

        }finally{

            await closeServer(deniedServer);
        }

        console.log(
            "PASS: Failed database guard denies gateway admission"
        );

        console.log(
            "PASS: Guard failure does not consume valid nonce"
        );

        console.log(
            "[85%] VERIFY FINAL DATABASE IDENTITY"
        );

        await guard(poolA);

        await guard(poolB);

        console.log(
            "ACTUAL_POSTGRESQL_NONCE_TEST=PASS"
        );

        console.log(
            "SYNTHETIC_NONCE_RETENTION=LOCAL_STAGING_ONLY"
        );

    }finally{

        await Promise.allSettled([

            closeServer(serverA),

            closeServer(serverB),

            closeServer(serverC)
        ]);

        await Promise.allSettled([

            poolA.end(),

            poolB.end()
        ]);

        config.password="";

        secret.fill(0);
    }
}

main().catch(error=>{

    console.log(
        "ACTUAL_POSTGRESQL_NONCE_TEST=FAIL"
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
            "EXPECTED="+String(error.expected)
        );

        console.log(
            "ACTUAL="+String(error.actual)
        );

        console.log(

            "ASSERTION_LINE="+

            String(error.stack || "")

                .split("\n")

                .find(line=>

                    line.includes(

                        "remoteLogoutActualGateway.R106.cjs:"
                    )
                )
        );
    }

    process.exitCode=1;
});