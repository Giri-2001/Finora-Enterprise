"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const http=require("node:http");

const {randomBytes}=require("node:crypto");

const {

    SEND,

    VERIFY,

    EVENTS,

    HOST

}=require("./remoteLogoutGatewayCore.R104.js");

const {

    createRemoteLogoutGatewayHttp,

    createRemoteLogoutDatabaseGateway

}=require("./remoteLogoutGatewayHttp.R105.js");

async function fixture(){

    const secret=randomBytes(32);

    const {

        createRemoteLogoutGatewaySigner

    }=await import(
        "./remoteLogoutGatewaySigner.R104.mjs"
    );

    const signer=
        await createRemoteLogoutGatewaySigner({

            secretHex:secret.toString("hex")
        });

    const used=new Set();

    let admissions=0;

    const gateway=createRemoteLogoutGatewayHttp({

        secret,

        nonceAdmission:{

            async admit(input){

                admissions++;

                const now=

                    Math.floor(Date.now()/1000);

                if(

                    Math.abs(
                        now-input.signedTimestamp
                    )>30 ||

                    used.has(input.nonceKey)

                ){

                    return false;
                }

                used.add(input.nonceKey);

                return true;
            }
        }
    });

    secret.fill(0);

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
                        ?.trustedIngress===true,

                path:verified?.path || null
            }));

        }catch{

            res.destroy();
        }
    });

    await new Promise(resolve=>

        server.listen(

            0,

            "127.0.0.1",

            resolve
        )
    );

    async function signed(path=SEND){

        const stream=path===EVENTS;

        return signer.sign({

            path,

            verifiedClientIp:"192.0.2.105",

            body:stream

                ?new Uint8Array()

                :Buffer.from('{"test":true}'),

            authorization:stream

                ?"Bearer "+"a".repeat(64)

                :""
        });
    }

    function request(signed,changes={}){

        return new Promise((resolve,reject)=>{

            const body=Object.hasOwn(changes,"body")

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

                path:changes.path || signed.path,

                method:
                    changes.method || signed.method,

                headers,

                agent:false

            },res=>{

                let text="";

                res.setEncoding("utf8");

                res.on("data",chunk=>{

                    text+=chunk;
                });

                res.on("error",reject);

                res.on("end",()=>{

                    resolve({

                        status:res.statusCode,

                        body:JSON.parse(text)
                    });
                });
            });

            req.setTimeout(5000,()=>{

                req.destroy(
                    Error("HTTP_TEST_TIMEOUT")
                );
            });

            req.on("error",reject);

            req.end(body);
        });
    }

    async function close(){

        server.closeAllConnections();

        await new Promise(resolve=>

            server.close(resolve)
        );
    }

    return {

        gateway,

        signed,

        request,

        close,

        admissions:()=>admissions
    };
}

async function run(work){

    const f=await fixture();

    try{

        await work(f);

    }finally{

        await f.close();
    }
}

for(const route of [SEND,VERIFY,EVENTS]){

    test("Actual signed HTTP route: "+route,async()=>{

        await run(async f=>{

            const r=await f.request(

                await f.signed(route)
            );

            assert.equal(r.status,200);

            assert.equal(r.body.success,true);

            assert.equal(r.body.trusted,true);

            assert.equal(r.body.path,route);

            assert.equal(f.admissions(),1);
        });
    });
}

test("HTTP signature replay rejected",async()=>{

    await run(async f=>{

        const signed=await f.signed();

        assert.equal(

            (await f.request(signed)).status,

            200
        );

        assert.equal(

            (await f.request(signed)).status,

            403
        );
    });
});

test("Concurrent HTTP replay admits exactly one",async()=>{

    await run(async f=>{

        const signed=await f.signed();

        const results=await Promise.all([

            f.request(signed),

            f.request(signed)
        ]);

        assert.deepEqual(

            results.map(r=>r.status).sort(),

            [200,403]
        );
    });
});

test("Actual HTTP body tampering rejected",async()=>{

    await run(async f=>{

        const r=await f.request(

            await f.signed(),

            {

                body:Buffer.from('{"test":false}')
            }
        );

        assert.equal(r.status,403);

        assert.equal(f.admissions(),0);
    });
});

test("Actual HTTP bearer substitution rejected",async()=>{

    await run(async f=>{

        const r=await f.request(

            await f.signed(EVENTS),

            {

                headers:{

                    authorization:

                        "Bearer "+"b".repeat(64)
                }
            }
        );

        assert.equal(r.status,403);

        assert.equal(f.admissions(),0);
    });
});

for(const [name,changes] of [

    [

        "Query string",

        {path:SEND+"?token=invalid"}
    ],

    [

        "Wrong HTTP method",

        {method:"DELETE"}
    ],

    [

        "Wrong host",

        {headers:{host:"example.com"}}
    ],

    [

        "Wrong origin",

        {headers:{origin:"https://example.com"}}
    ],

    [

        "Cookie authentication",

        {headers:{cookie:"session=invalid"}}
    ],

    [

        "Content encoding",

        {headers:{"content-encoding":"gzip"}}
    ],

    [

        "Wrong Accept",

        {headers:{accept:"text/plain"}}
    ],

    [

        "Spoofed trusted IP",

        {

            headers:{

                "x-paisarule-remote-auth-ip":

                    "192.0.2.106"
            }
        }
    ],

    [

        "Oversized body",

        {body:Buffer.alloc(1025)}
    ],

    [

        "Empty POST body",

        {body:Buffer.alloc(0)}
    ]

]){

    test(name+" rejected over HTTP",async()=>{

        await run(async f=>{

            const r=await f.request(

                await f.signed(),

                changes
            );

            assert.equal(r.status,403);

            assert.equal(f.admissions(),0);
        });
    });
}

test("GET request body rejected",async()=>{

    await run(async f=>{

        const r=await f.request(

            await f.signed(EVENTS),

            {body:Buffer.from("invalid")}
        );

        assert.equal(r.status,403);

        assert.equal(f.admissions(),0);
    });
});

test("Duplicate raw HTTP header rejected",async()=>{

    await run(async f=>{

        const r=await f.request(

            await f.signed(),

            {

                headers:{

                    "x-paisarule-remote-auth-ip":[

                        "192.0.2.105",

                        "192.0.2.106"
                    ]
                }
            }
        );

        assert.equal(r.status,403);

        assert.equal(f.admissions(),0);
    });
});

test("Caller cannot manufacture trusted context",async()=>{

    await run(async f=>{

        assert.equal(

            f.gateway.verifiedContext({

                trustedIngress:true,

                trustedIp:"192.0.2.105"
            }),

            null
        );
    });
});

test("Database gateway requires trusted dependencies",()=>{

    assert.throws(

        ()=>createRemoteLogoutDatabaseGateway(),

        /REMOTE_DATABASE_GATEWAY_REQUIRED/
    );
});