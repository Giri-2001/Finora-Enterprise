"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {randomUUID}=require("node:crypto");

const {

    SEND,

    VERIFY,

    EVENTS

}=require("./remoteLogoutGatewayCore.R104.js");

const {

    createRemoteLogoutDispatch

}=require("./remoteLogoutDispatch.R107.js");

function fixture(options={}){

    const intentId=randomUUID();

    const challengeId=randomUUID();

    const recoveryToken="a".repeat(64);

    const digest="b".repeat(64);

    const token="c".repeat(64);

    const context=Object.freeze({

        trustedIngress:true,

        trustedIp:"192.0.2.107"
    });

    const verified=new WeakMap();

    const calls={

        gateway:0,

        issue:0,

        verify:0,

        digest:0,

        stream:0
    };

    const replacement={

        success:true,

        status:"OWNER_LOGGED_IN",

        previousSessionRevoked:true,

        role:"OWNER",

        ownerId:randomUUID(),

        businessId:randomUUID(),

        branchId:randomUUID(),

        username:"testowner",

        sessionId:randomUUID(),

        sessionToken:token,

        expiresAt:new Date(
            Date.now()+3600000
        ).toISOString(),

        passwordHash:"private-password-hash"
    };

    const dispatcher=
        createRemoteLogoutDispatch({

            enabled:options.enabled!==false,

            gateway:{

                async authenticate(req){

                    calls.gateway++;

                    if(options.deny){

                        return null;
                    }

                    verified.set(req,context);

                    return {

                        verified:true,

                        path:req.url,

                        method:req.method,

                        payload:req.payload
                    };
                },

                verifiedContext(req){

                    return options.noContext

                        ?null

                        :verified.get(req);
                }
            },

            identities:{

                tokenDigest(value){

                    calls.digest++;

                    assert.equal(
                        value,recoveryToken
                    );

                    return digest;
                }
            },

            issueService:{

                async issue(input,ctx){

                    calls.issue++;

                    assert.equal(ctx,context);

                    assert.deepEqual(input,{

                        intentId,

                        recoveryToken
                    });

                    if(options.issueThrows){

                        throw Error(
                            "PRIVATE_DATABASE_ERROR"
                        );
                    }

                    if(options.issueFailure){

                        return {

                            success:false,

                            status:
                                options.issueFailure
                        };
                    }

                    return {

                        success:true,

                        status:"OTP_SENT",

                        challengeId,

                        expiresAt:new Date(
                            Date.now()+300000
                        ).toISOString(),

                        resendAfter:new Date(
                            Date.now()+60000
                        ).toISOString(),

                        code:"123456",

                        email:"private@gmail.com"
                    };
                }
            },

            atomicService:{

                async verifyAndLogout(input,ctx){

                    calls.verify++;

                    assert.equal(ctx,context);

                    assert.deepEqual(input,{

                        intentId,

                        intentDigest:digest,

                        challengeId,

                        code:"123456"
                    });

                    if(options.verifyFailure){

                        return {

                            success:false,

                            status:
                                options.verifyFailure,

                            sessionToken:token
                        };
                    }

                    return {

                        ...replacement,

                        ...options.replacement
                    };
                }
            },

            streamService:{

                async open(){

                    calls.stream++;

                    return {

                        success:false,

                        status:
                            "OWNER_SESSION_INVALID"
                    };
                }
            }
        });

    async function request(path,payload,method="POST"){

        const req={

            url:path,

            method,

            payload,

            aborted:false
        };

        const headers={};

        const res={

            destroyed:false,

            writableEnded:false,

            headersSent:false,

            statusCode:200,

            setHeader(key,value){

                headers[key.toLowerCase()]=value;
            },

            end(text){

                this.writableEnded=true;

                this.text=text;
            }
        };

        const handled=await dispatcher.handle(

            req,res
        );

        return {

            handled,

            status:res.statusCode,

            headers,

            body:res.text

                ?JSON.parse(res.text)

                :null
        };
    }

    return {

        request,

        calls,

        token,

        send:{

            intentId,

            recoveryToken
        },

        verify:{

            intentId,

            recoveryToken,

            challengeId,

            code:"123456"
        }
    };
}

test("Signed send routes to OTP service",async()=>{

    const f=fixture();

    const r=await f.request(SEND,f.send);

    assert.equal(r.status,200);

    assert.equal(r.body.status,"OTP_SENT");

    assert.equal(f.calls.issue,1);

    assert.equal(f.calls.verify,0);

    assert.equal(
        r.headers["cache-control"],
        "no-store"
    );
});

test("OTP response never exposes code or full Gmail",async()=>{

    const f=fixture();

    const r=await f.request(SEND,f.send);

    assert.equal(
        Object.hasOwn(r.body,"code"),
        false
    );

    assert.equal(
        Object.hasOwn(r.body,"email"),
        false
    );
});

test("Signed verify creates internal replacement response",async()=>{

    const f=fixture();

    const r=await f.request(
        VERIFY,f.verify
    );

    assert.equal(r.status,200);

    assert.equal(
        r.body.previousSessionRevoked,
        true
    );

    assert.equal(
        r.body.sessionToken,
        f.token
    );

    assert.equal(
        Object.hasOwn(
            r.body,"passwordHash"
        ),
        false
    );

    assert.equal(f.calls.digest,1);

    assert.equal(f.calls.verify,1);
});

test("Unauthorized request never invokes OTP services",async()=>{

    const f=fixture({deny:true});

    assert.equal(

        (await f.request(SEND,f.send)).status,

        403
    );

    assert.equal(

        (await f.request(VERIFY,f.verify)).status,

        403
    );

    assert.equal(f.calls.issue,0);

    assert.equal(f.calls.verify,0);
});

test("Verified signature without private context denied",async()=>{

    const f=fixture({noContext:true});

    assert.equal(

        (await f.request(SEND,f.send)).status,

        403
    );

    assert.equal(f.calls.issue,0);
});

test("Caller supplied Gmail is rejected",async()=>{

    const f=fixture();

    const r=await f.request(SEND,{

        ...f.send,

        email:"other@gmail.com"
    });

    assert.equal(r.status,400);

    assert.equal(f.calls.issue,0);
});

test("Caller supplied owner or session ID rejected",async()=>{

    const f=fixture();

    const r=await f.request(VERIFY,{

        ...f.verify,

        ownerId:randomUUID(),

        sessionId:randomUUID()
    });

    assert.equal(r.status,400);

    assert.equal(f.calls.verify,0);
});

test("Client supplied intent digest rejected",async()=>{

    const f=fixture();

    const r=await f.request(VERIFY,{

        ...f.verify,

        intentDigest:"d".repeat(64)
    });

    assert.equal(r.status,400);

    assert.equal(f.calls.digest,0);
});

test("Malformed recovery token denied",async()=>{

    const f=fixture();

    const r=await f.request(SEND,{

        ...f.send,

        recoveryToken:"invalid"
    });

    assert.equal(r.status,400);

    assert.equal(f.calls.issue,0);
});

test("Malformed intent UUID denied",async()=>{

    const f=fixture();

    const r=await f.request(SEND,{

        ...f.send,

        intentId:"invalid"
    });

    assert.equal(r.status,400);
});

test("Malformed challenge UUID denied",async()=>{

    const f=fixture();

    const r=await f.request(VERIFY,{

        ...f.verify,

        challengeId:"invalid"
    });

    assert.equal(r.status,400);
});

test("OTP must be exactly six digit string",async()=>{

    const f=fixture();

    for(const code of [

        123456,

        "12345",

        "1234567",

        "12a456",

        null

    ]){

        const r=await f.request(VERIFY,{

            ...f.verify,

            code
        });

        assert.equal(r.status,400);
    }

    assert.equal(f.calls.verify,0);
});

test("Wrong OTP response never exposes replacement token",async()=>{

    const f=fixture({

        verifyFailure:"OTP_INVALID"
    });

    const r=await f.request(
        VERIFY,f.verify
    );

    assert.equal(r.status,409);

    assert.equal(
        r.body.status,
        "OTP_INVALID"
    );

    assert.equal(
        Object.hasOwn(r.body,"sessionToken"),
        false
    );
});

test("Unconfirmed revocation cannot report login success",async()=>{

    const f=fixture({

        replacement:{

            previousSessionRevoked:false
        }
    });

    const r=await f.request(
        VERIFY,f.verify
    );

    assert.equal(r.status,503);

    assert.equal(r.body.success,false);

    assert.equal(
        Object.hasOwn(r.body,"sessionToken"),
        false
    );
});

test("Rate limit returns HTTP 429",async()=>{

    const f=fixture({

        issueFailure:
            "REMOTE_LOGOUT_RATE_LIMITED"
    });

    const r=await f.request(SEND,f.send);

    assert.equal(r.status,429);
});

test("Database exception response is sanitized",async()=>{

    const f=fixture({

        issueThrows:true
    });

    const r=await f.request(SEND,f.send);

    assert.equal(r.status,503);

    assert.equal(

        JSON.stringify(r.body).includes(
            "PRIVATE_DATABASE_ERROR"
        ),

        false
    );
});

test("Unknown service status cannot leak internals",async()=>{

    const f=fixture({

        issueFailure:
            "PRIVATE_INTERNAL_DIAGNOSTIC"
    });

    const r=await f.request(SEND,f.send);

    assert.equal(

        r.body.status,

        "REMOTE_LOGOUT_UNAVAILABLE"
    );
});

test("Query strings rejected before authentication",async()=>{

    const f=fixture();

    const r=await f.request(

        SEND+"?token=invalid",

        f.send
    );

    assert.equal(r.status,400);

    assert.equal(f.calls.gateway,0);
});

test("Wrong POST method rejected",async()=>{

    const f=fixture();

    const r=await f.request(

        SEND,

        f.send,

        "GET"
    );

    assert.equal(r.status,405);

    assert.equal(f.calls.gateway,0);
});

test("Existing legacy login route remains untouched",async()=>{

    const f=fixture();

    const r=await f.request(

        "/owner/auth/login",

        {}
    );

    assert.equal(r.handled,false);

    assert.equal(f.calls.gateway,0);
});

test("Disabled feature never invokes authentication",async()=>{

    const f=fixture({enabled:false});

    for(const path of [SEND,VERIFY,EVENTS]){

        const r=await f.request(path,{});

        assert.equal(r.status,404);
    }

    assert.equal(f.calls.gateway,0);
});

test("Enabled dispatcher requires all dependencies",()=>{

    assert.throws(

        ()=>createRemoteLogoutDispatch({

            enabled:true
        }),

        /REMOTE_DISPATCH_DEPENDENCIES_REQUIRED/
    );
});