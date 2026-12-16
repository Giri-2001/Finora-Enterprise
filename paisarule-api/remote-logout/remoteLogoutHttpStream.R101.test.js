"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const http=require("node:http");

const {

    randomUUID,

    createHash

}=require("node:crypto");

const {

    CHANNEL,

    createSessionEventHub

}=require("./remoteLogoutEvents.R97.js");

const {

    createAuthenticatedSessionStream

}=require("./remoteLogoutStream.R100.js");

const {

    ROUTE,

    createOwnerSessionEventHttp

}=require("./remoteLogoutHttpStream.R101.js");

async function waitFor(predicate,timeout=3000){

    const deadline=performance.now()+timeout;

    while(performance.now()<deadline){

        if(predicate()){
            return;
        }

        await new Promise(
            resolve=>setTimeout(resolve,10)
        );
    }

    assert.fail("HTTP_EVENT_WAIT_TIMEOUT");
}

async function fixture(options={}){

    const hub=createSessionEventHub();

    hub.setReady(true);

    const token="a".repeat(64);

    const digest=createHash("sha256")

        .update(token,"utf8")

        .digest("hex");

    const now=Date.now();

    const identity={

        active:true,

        role:"OWNER",

        revokedAt:null,

        sessionId:randomUUID(),

        ownerId:randomUUID(),

        businessId:randomUUID(),

        branchId:randomUUID(),

        databaseNow:new Date(now).toISOString(),

        expiresAt:new Date(

            now+(options.remainingMs ?? 3600000)

        ).toISOString()
    };

    let active=true;

    let calls=0;

    const service=createAuthenticatedSessionStream({

        hub,

        heartbeatMs:100,

        maximumStreamMs:
            options.maximumStreamMs || 2000,

        async authenticateSession(value){

            calls++;

            if(options.authThrows){

                throw Error("PRIVATE_DATABASE_ERROR");
            }

            return active && value===digest

                ? identity

                : null;
        }
    });

    const route=createOwnerSessionEventHttp({

        enabled:options.enabled!==false,

        streamService:service,

        async authenticateIngress(){

            // Loopback test harness only.
            // Not a production ingress verifier.

            return {

                verified:options.trusted!==false
            };
        }
    });

    const server=http.createServer(async(req,res)=>{

        try{

            if(!await route.handle(req,res)){

                res.statusCode=404;

                res.end("NOT_FOUND");
            }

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

    const base=

        "http://127.0.0.1:"+

        server.address().port;

    function notify(id=identity.sessionId){

        hub.acceptNotification({

            channel:CHANNEL,

            payload:JSON.stringify({

                sessionId:id,

                reason:"VERIFIED_REMOTE_LOGOUT"
            })
        });
    }

    async function request({

        path=ROUTE,

        method="GET",

        authorization="Bearer "+token,

        accept="text/event-stream",

        headers={}

    }={}){

        return new Promise((resolve,reject)=>{

            const requestHeaders={

                Accept:accept,

                ...headers
            };

            if(authorization!==null){

                requestHeaders.Authorization=
                    authorization;
            }

            const req=http.request(

                base+path,

                {

                    method,

                    headers:requestHeaders,

                    agent:false
                },

                res=>{

                    const response={

                        status:res.statusCode,

                        headers:res.headers,

                        text:"",

                        ended:false,

                        req,

                        res
                    };

                    res.setEncoding("utf8");

                    res.on("data",chunk=>{

                        response.text+=chunk;
                    });

                    res.on("end",()=>{

                        response.ended=true;
                    });

                    res.on("error",()=>{});

                    resolve(response);
                }
            );

            req.on("error",reject);

            req.end();
        });
    }

    async function close(){

        hub.invalidate();

        server.closeAllConnections();

        await new Promise(resolve=>

            server.close(resolve)
        );
    }

    return {

        hub,

        request,

        notify,

        close,

        identity,

        token,

        calls:()=>calls,

        deactivate:()=>active=false
    };
}

async function run(options,work){

    const f=await fixture(options);

    try{

        await work(f);

    }finally{

        await f.close();
    }
}

test("Actual HTTP SSE stream opens securely",async()=>{

    await run({},async f=>{

        const r=await f.request();

        await waitFor(()=>

            r.text.includes("session-ready")
        );

        assert.equal(r.status,200);

        assert.match(

            r.headers["content-type"],

            /^text\/event-stream/
        );

        assert.match(

            r.headers["cache-control"],

            /no-store/
        );

        assert.equal(f.calls(),2);

        assert.equal(

            f.hub.status().subscribers,

            1
        );

        r.req.destroy();
    });
});

test("Exact revocation travels over real HTTP",async()=>{

    await run({},async f=>{

        const r=await f.request();

        await waitFor(()=>

            r.text.includes("session-ready")
        );

        f.notify(randomUUID());

        assert.equal(
            f.hub.status().subscribers,
            1
        );

        f.deactivate();

        const start=performance.now();

        f.notify();

        await waitFor(()=>r.ended);

        const elapsed=Math.round(
            performance.now()-start
        );

        assert.ok(

            r.text.includes(
                "event: session-revoked"
            )
        );

        assert.equal(

            r.text.includes(f.token),

            false
        );

        assert.equal(
            f.hub.status().subscribers,
            0
        );

        console.log(
            "LOCAL_HTTP_EVENT_DELIVERY_MS="+elapsed
        );

        const retry=await f.request();

        assert.equal(retry.status,401);
    });
});

test("Missing bearer token denied",async()=>{

    await run({},async f=>{

        const r=await f.request({

            authorization:null
        });

        assert.equal(r.status,401);

        assert.equal(f.calls(),0);
    });
});

test("Unknown bearer token denied",async()=>{

    await run({},async f=>{

        const r=await f.request({

            authorization:
                "Bearer "+"b".repeat(64)
        });

        assert.equal(r.status,401);
    });
});

test("Unverified ingress denied",async()=>{

    await run({trusted:false},async f=>{

        const r=await f.request();

        assert.equal(r.status,403);

        assert.equal(f.calls(),0);
    });
});

test("Disabled feature returns not found",async()=>{

    await run({enabled:false},async f=>{

        const r=await f.request();

        assert.equal(r.status,404);

        assert.equal(f.calls(),0);
    });
});

test("URL query parameters are denied",async()=>{

    await run({},async f=>{

        const r=await f.request({

            path:ROUTE+"?sessionId=invalid"
        });

        assert.equal(r.status,400);

        assert.equal(f.calls(),0);
    });
});

test("Unexpected HTTP method denied",async()=>{

    await run({},async f=>{

        const r=await f.request({

            method:"POST"
        });

        assert.equal(r.status,400);

        assert.equal(f.calls(),0);
    });
});

test("Direct cookie authentication denied",async()=>{

    await run({},async f=>{

        const r=await f.request({

            headers:{

                Cookie:"session=invalid"
            }
        });

        assert.equal(r.status,400);
    });
});

test("Incorrect Accept header denied",async()=>{

    await run({},async f=>{

        const r=await f.request({

            accept:"application/json"
        });

        assert.equal(r.status,406);
    });
});

test("HTTP disconnect removes subscriber",async()=>{

    await run({},async f=>{

        const r=await f.request();

        await waitFor(()=>

            r.text.includes("session-ready")
        );

        r.req.destroy();

        await waitFor(()=>

            f.hub.status().subscribers===0
        );
    });
});

test("Listener outage closes HTTP stream",async()=>{

    await run({},async f=>{

        const r=await f.request();

        f.hub.invalidate();

        await waitFor(()=>r.ended);

        assert.ok(

            r.text.includes(
                "event: session-revalidate"
            )
        );
    });
});

test("HTTP heartbeat never renews session",async()=>{

    await run({},async f=>{

        const r=await f.request();

        await waitFor(()=>

            r.text.includes(": heartbeat")
        );

        assert.equal(f.calls(),2);

        r.req.destroy();
    });
});

test("Expired authoritative identity denied",async()=>{

    await run({

        remainingMs:-1000

    },async f=>{

        const r=await f.request();

        assert.equal(r.status,401);

        assert.equal(

            f.hub.status().subscribers,

            0
        );
    });
});

test("Near expiry stream requires revalidation",async()=>{

    await run({

        remainingMs:250

    },async f=>{

        const r=await f.request();

        assert.equal(r.status,200);

        await waitFor(()=>r.ended);

        assert.ok(

            r.text.includes(
                "event: session-revalidate"
            )
        );

        assert.equal(

            f.hub.status().subscribers,

            0
        );
    });
});

test("Database failure does not expose internals",async()=>{

    await run({authThrows:true},async f=>{

        const r=await f.request();

        await waitFor(()=>r.ended);

        assert.equal(r.status,503);

        assert.equal(

            r.text.includes(
                "PRIVATE_DATABASE_ERROR"
            ),

            false
        );
    });
});

test("Enabled HTTP route requires trusted dependencies",()=>{

    assert.throws(

        ()=>createOwnerSessionEventHttp({

            enabled:true
        }),

        /HTTP_STREAM_DEPENDENCIES_REQUIRED/
    );
});