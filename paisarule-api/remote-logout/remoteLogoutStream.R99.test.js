"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {

    randomUUID,

    createHash

}=require("node:crypto");

const {

    CHANNEL,

    createSessionEventHub

}=require("./remoteLogoutEvents.R97.js");

const {

    createAuthenticatedSessionStream,

    encodeSessionEvent

}=require("./remoteLogoutStream.R99.js");

function fixture(options={}){

    const hub=createSessionEventHub();

    hub.setReady(true);

    const token="a".repeat(64);

    const identity={

        active:true,

        role:"OWNER",

        revokedAt:null,

        ownerId:randomUUID(),

        branchId:randomUUID(),

        sessionId:randomUUID()
    };

    const events=[];

    const digests=[];

    let closed=0;

    let calls=0;

    const controller=new AbortController();

    function revoke(id=identity.sessionId){

        return hub.acceptNotification({

            channel:CHANNEL,

            payload:JSON.stringify({

                sessionId:id,

                reason:"VERIFIED_REMOTE_LOGOUT"
            })
        });
    }

    const service=createAuthenticatedSessionStream({

        hub,

        heartbeatMs:50,

        maximumStreamMs:
            options.maximumStreamMs || 1000,

        async authenticateSession(digest){

            calls++;

            digests.push(digest);

            if(options.authThrows){

                throw Error("TEST_AUTH_FAILURE");
            }

            if(options.invalid){

                return null;
            }

            if(calls===2){

                if(options.revokeDuringValidation){

                    revoke();
                }

                if(options.outageDuringValidation){

                    hub.invalidate();
                }

                if(options.invalidSecond){

                    return null;
                }

                if(options.changedSession){

                    return {

                        ...identity,

                        sessionId:randomUUID()
                    };
                }

                if(options.abortDuringValidation){

                    controller.abort();
                }
            }

            return identity;
        }
    });

    const input={

        sessionToken:token,

        context:{

            trustedIngress:true,

            signal:controller.signal
        },

        sink:{

            send(event){

                events.push(event);

                if(options.backpressure){

                    return false;
                }

                return true;
            },

            close(){

                closed++;
            }
        }
    };

    return {

        hub,

        service,

        input,

        identity,

        token,

        events,

        digests,

        controller,

        revoke,

        calls:()=>calls,

        closed:()=>closed
    };
}

test("Valid token establishes authenticated stream",async()=>{

    const f=fixture();

    const result=await f.service.open(f.input);

    try{

        assert.equal(result.success,true);

        assert.equal(f.calls(),2);

        assert.deepEqual(f.events,[{

            type:"SESSION_STREAM_READY"
        }]);

        assert.equal(
            f.hub.status().subscribers,
            1
        );

    }finally{

        result.close?.();
    }
});

test("Authority receives digest not plaintext token",async()=>{

    const f=fixture();

    const result=await f.service.open(f.input);

    try{

        const digest=createHash("sha256")

            .update(f.token,"utf8")

            .digest("hex");

        assert.deepEqual(
            f.digests,
            [digest,digest]
        );

        assert.equal(
            f.digests.includes(f.token),
            false
        );

    }finally{

        result.close?.();
    }
});

test("Untrusted ingress blocked",async()=>{

    const f=fixture();

    f.input.context.trustedIngress=false;

    const r=await f.service.open(f.input);

    assert.equal(r.success,false);

    assert.equal(f.calls(),0);
});

test("Malformed token blocked",async()=>{

    const f=fixture();

    f.input.sessionToken="invalid";

    const r=await f.service.open(f.input);

    assert.equal(r.success,false);

    assert.equal(f.calls(),0);
});

test("Inactive session cannot subscribe",async()=>{

    const f=fixture({invalid:true});

    const r=await f.service.open(f.input);

    assert.equal(
        r.status,
        "OWNER_SESSION_INVALID"
    );

    assert.equal(
        f.hub.status().subscribers,
        0
    );
});

test("Caller supplied session ID ignored",async()=>{

    const f=fixture();

    const unrelated=randomUUID();

    f.input.sessionId=unrelated;

    const r=await f.service.open(f.input);

    try{

        assert.equal(r.success,true);

        assert.equal(f.revoke(unrelated),0);

        assert.equal(f.revoke(),1);

        assert.equal(
            f.events.at(-1).type,
            "SESSION_REVOKED"
        );

    }finally{

        r.close?.();
    }
});

test("Revocation during subscription validation blocks stream",async()=>{

    const f=fixture({

        revokeDuringValidation:true
    });

    const r=await f.service.open(f.input);

    assert.equal(r.success,false);

    assert.equal(
        r.status,
        "OWNER_SESSION_INVALID"
    );

    assert.equal(f.events.length,0);

    assert.equal(
        f.hub.status().subscribers,
        0
    );
});

test("Second authoritative validation catches missed revocation",async()=>{

    const f=fixture({

        invalidSecond:true
    });

    const r=await f.service.open(f.input);

    assert.equal(
        r.status,
        "OWNER_SESSION_INVALID"
    );

    assert.equal(f.events.length,0);

    assert.equal(
        f.hub.status().subscribers,
        0
    );
});

test("Changed session cannot inherit old subscription",async()=>{

    const f=fixture({

        changedSession:true
    });

    const r=await f.service.open(f.input);

    assert.equal(r.success,false);

    assert.equal(
        f.hub.status().subscribers,
        0
    );
});

test("Listener outage during validation fails closed",async()=>{

    const f=fixture({

        outageDuringValidation:true
    });

    const r=await f.service.open(f.input);

    assert.equal(
        r.status,
        "SESSION_STREAM_UNAVAILABLE"
    );

    assert.equal(f.events.length,0);
});

test("Exact revocation ends active stream",async()=>{

    const f=fixture();

    await f.service.open(f.input);

    f.revoke();

    assert.deepEqual(f.events.at(-1),{

        type:"SESSION_REVOKED",

        reason:"VERIFIED_REMOTE_LOGOUT"
    });

    assert.equal(f.closed(),1);

    assert.equal(
        f.hub.status().subscribers,
        0
    );
});

test("Listener disconnect requests revalidation",async()=>{

    const f=fixture();

    await f.service.open(f.input);

    f.hub.invalidate();

    assert.equal(

        f.events.at(-1).type,

        "SESSION_REVALIDATION_REQUIRED"
    );

    assert.equal(f.closed(),1);
});

test("Client disconnect cleans subscription",async()=>{

    const f=fixture();

    await f.service.open(f.input);

    f.controller.abort();

    assert.equal(f.closed(),1);

    assert.equal(
        f.hub.status().subscribers,
        0
    );
});

test("Client abort during authentication cleans subscription",async()=>{

    const f=fixture({

        abortDuringValidation:true
    });

    const r=await f.service.open(f.input);

    assert.equal(r.success,false);

    assert.equal(
        f.hub.status().subscribers,
        0
    );
});

test("Heartbeat does not reauthenticate or renew session",async()=>{

    const f=fixture();

    const r=await f.service.open(f.input);

    try{

        await new Promise(

            resolve=>setTimeout(resolve,130)
        );

        assert.ok(

            f.events.some(

                e=>e.type==="HEARTBEAT"
            )
        );

        assert.equal(f.calls(),2);

    }finally{

        r.close?.();
    }
});

test("Bounded stream lifetime requires new authentication",async()=>{

    const f=fixture({

        maximumStreamMs:100
    });

    await f.service.open(f.input);

    await new Promise(

        resolve=>setTimeout(resolve,180)
    );

    assert.equal(

        f.events.at(-1).type,

        "SESSION_REVALIDATION_REQUIRED"
    );

    assert.equal(f.closed(),1);
});

test("Transport backpressure closes stream",async()=>{

    const f=fixture({

        backpressure:true
    });

    const r=await f.service.open(f.input);

    assert.equal(r.success,false);

    assert.equal(
        f.hub.status().subscribers,
        0
    );
});

test("Authority exception is sanitized",async()=>{

    const f=fixture({

        authThrows:true
    });

    const r=await f.service.open(f.input);

    assert.equal(
        r.status,
        "SESSION_STREAM_UNAVAILABLE"
    );
});

test("Duplicate close does not retain references",async()=>{

    const f=fixture();

    const r=await f.service.open(f.input);

    assert.equal(r.close(),true);

    assert.equal(r.close(),false);

    assert.equal(f.closed(),1);
});

test("SSE heartbeat is transport comment only",()=>{

    assert.equal(

        encodeSessionEvent({

            type:"HEARTBEAT"

        }),

        ": heartbeat\n\n"
    );
});

test("SSE encoding strips unapproved sensitive fields",()=>{

    const value=encodeSessionEvent({

        type:"SESSION_REVOKED",

        reason:"VERIFIED_REMOTE_LOGOUT",

        sessionToken:"secret-token",

        email:"private@gmail.com"
    });

    assert.ok(value.includes("session-revoked"));

    assert.equal(value.includes("secret-token"),false);

    assert.equal(value.includes("private@gmail.com"),false);

    assert.ok(value.endsWith("\n\n"));
});

test("Unknown SSE event rejected",()=>{

    assert.throws(

        ()=>encodeSessionEvent({

            type:"UNKNOWN"
        }),

        /SESSION_EVENT_NOT_ALLOWED/
    );
});

test("Missing stream authority rejected",()=>{

    assert.throws(

        ()=>createAuthenticatedSessionStream(),

        /SESSION_STREAM_DEPENDENCIES_REQUIRED/
    );
});