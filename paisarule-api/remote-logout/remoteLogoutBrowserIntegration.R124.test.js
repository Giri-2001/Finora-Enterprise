"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {randomUUID}=require("node:crypto");

const ORIGIN="https://paisarule.com";

const LOGIN="/owner/auth/login";

const SESSION="/owner/auth/session";

const SEND="/owner/auth/remote-logout/send";

const VERIFY="/owner/auth/remote-logout/verify";

async function fixture(options={}){

    const {

        createBrowserRecoveryIntegration

    }=await import(

        "../../paisarule-registration-worker/ownerRemoteLogoutIntegration.R124.mjs"
    );

    const calls=[];

    const remoteCalls=[];

    const intent={

        intentId:randomUUID(),

        recoveryToken:"a".repeat(64)
    };

    const conflict={

        success:false,

        status:"ALREADY_LOGGED_IN",

        recoveryAvailable:true,

        ...intent,

        maskedEmail:"durxxx171@gmail.com",

        recoveryExpiresAt:

            new Date(Date.now()+600000)
                .toISOString(),

        email:"private.owner171@gmail.com",

        oldSessionToken:"e".repeat(64),

        device:{

            deviceName:"Test Laptop",

            platform:"WINDOWS_EXE",

            loginAt:new Date().toISOString(),

            location:{

                city:"Test City",

                countryCode:"IN",

                approximate:true
            }
        },

        ...options.conflict
    };

    const env={

        PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED:

            options.flag ?? "1",

        PAISARULE_REMOTE_LOGOUT_GATEWAY_SECRET_HEX:

            "b".repeat(64)
    };

    const handle=createBrowserRecoveryIntegration({

        enabled:options.enabled!==false,

        async verifiedClientIp(){

            return "192.0.2.124";
        },

        async existingFetch(request){

            const route=new URL(
                request.url
            ).pathname;

            calls.push({

                route,

                method:request.method,

                authorization:
                    request.headers.get(
                        "authorization"
                    )
            });

            if(route===LOGIN){

                return Response.json(

                    conflict,

                    {status:409}
                );
            }

            if(route===SESSION){

                return Response.json(

                    options.sessionBody || {

                        success:false,

                        status:
                            "OWNER_SESSION_INVALID"
                    },

                    {

                        status:
                            options.sessionStatus ?? 401
                    }
                );
            }

            return new Response("LEGACY_ROUTE");
        },

        async fetchImpl(url,init){

            remoteCalls.push({url,init});

            if(url.endsWith(SEND)){

                return Response.json({

                    success:true,

                    status:"OTP_SENT",

                    challengeId:randomUUID(),

                    expiresAt:

                        new Date(Date.now()+300000)
                            .toISOString(),

                    resendAfter:

                        new Date(Date.now()+60000)
                            .toISOString()
                });
            }

            return Response.json({

                success:true,

                status:"OWNER_LOGGED_IN",

                role:"OWNER",

                previousSessionRevoked:true,

                ownerId:randomUUID(),

                businessId:randomUUID(),

                branchId:randomUUID(),

                sessionId:randomUUID(),

                sessionToken:"c".repeat(64),

                username:"testowner",

                expiresAt:

                    new Date(Date.now()+3600000)
                        .toISOString()
            });
        }
    });

    async function request(
        route,payload,headers={}
    ){

        return handle(

            new Request(ORIGIN+route,{

                method:"POST",

                headers:{

                    origin:ORIGIN,

                    "sec-fetch-site":"same-origin",

                    "x-paisarule-browser-session":"1",

                    "content-type":"application/json",

                    ...headers
                },

                body:JSON.stringify(payload)

            }),

            env,

            {}
        );
    }

    const login=()=>request(

        LOGIN,

        {

            username:"testowner",

            password:"synthetic-test-password"
        }
    );

    return {

        request,

        login,

        intent,

        calls,

        remoteCalls,

        env,

        cookie:

            "__Host-paisarule_owner="+

            "d".repeat(64)
    };
}

test("Browser Login forwards verified masked Gmail",async()=>{

    const f=await fixture();

    const response=await f.login();

    assert.equal(response.status,409);

    const data=await response.json();

    assert.equal(data.status,"ALREADY_LOGGED_IN");

    assert.equal(data.recoveryAvailable,true);

    assert.equal(
        data.maskedEmail,
        "durxxx171@gmail.com"
    );

    assert.equal(
        data.device.deviceName,
        "Test Laptop"
    );

    assert.equal(
        Object.hasOwn(data,"email"),
        false
    );

    assert.equal(
        Object.hasOwn(data,"oldSessionToken"),
        false
    );

    assert.equal(
        response.headers.get("set-cookie"),
        null
    );
});

test("Disabled feature preserves legacy Login conflict",async()=>{

    const f=await fixture({enabled:false});

    const response=await f.login();

    assert.equal(response.status,409);

    const data=await response.json();

    assert.equal(
        Object.hasOwn(data,"recoveryToken"),
        false
    );

    assert.equal(
        f.env.PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED,
        "1"
    );
});

test("Release flag disabled preserves legacy conflict",async()=>{

    const f=await fixture({flag:"0"});

    const response=await f.login();

    const data=await response.json();

    assert.equal(response.status,409);

    assert.equal(
        Object.hasOwn(data,"recoveryToken"),
        false
    );
});

test("Expired recovery intent cannot reach browser",async()=>{

    const f=await fixture({

        conflict:{

            recoveryExpiresAt:

                new Date(Date.now()-1000)
                    .toISOString()
        }
    });

    const response=await f.login();

    assert.equal(response.status,409);

    assert.equal(

        Object.hasOwn(

            await response.json(),

            "recoveryToken"
        ),

        false
    );
});

test("Active browser session blocks recovery overwrite",async()=>{

    const f=await fixture({

        sessionStatus:200,

        sessionBody:{

            success:true,

            status:"OWNER_SESSION_VALID",

            role:"OWNER"
        }
    });

    const response=await f.request(

        VERIFY,

        {

            ...f.intent,

            challengeId:randomUUID(),

            code:"123456"
        },

        {cookie:f.cookie}
    );

    assert.equal(response.status,409);

    assert.equal(f.remoteCalls.length,0);

    assert.equal(f.calls[0].route,SESSION);

    assert.equal(f.calls[0].method,"GET");
});

test("Definitively invalid old cookie permits OTP send",async()=>{

    const f=await fixture();

    const response=await f.request(

        SEND,

        f.intent,

        {cookie:f.cookie}
    );

    assert.equal(response.status,200);

    assert.equal(f.remoteCalls.length,1);

    assert.equal(f.calls[0].route,SESSION);

    assert.equal(f.calls[0].method,"GET");
});

test("Uncertain session response cannot authorize overwrite",async()=>{

    const f=await fixture({

        sessionStatus:503,

        sessionBody:{

            success:false,

            status:"SESSION_UNAVAILABLE"
        }
    });

    const response=await f.request(

        SEND,

        f.intent,

        {cookie:f.cookie}
    );

    assert.equal(response.status,503);

    assert.equal(f.remoteCalls.length,0);
});

test("Login conflict to OTP to replacement cookie",async()=>{

    const f=await fixture();

    const conflictResponse=await f.login();

    const conflict=await conflictResponse.json();

    assert.equal(conflict.recoveryAvailable,true);

    const intent={

        intentId:conflict.intentId,

        recoveryToken:conflict.recoveryToken
    };

    const sentResponse=await f.request(

        SEND,

        intent
    );

    assert.equal(sentResponse.status,200);

    const sent=await sentResponse.json();

    const verified=await f.request(

        VERIFY,

        {

            ...intent,

            challengeId:sent.challengeId,

            code:"012345"
        }
    );

    assert.equal(verified.status,200);

    assert.ok(

        verified.headers.get("set-cookie")
            .includes("HttpOnly")
    );

    const result=await verified.json();

    assert.equal(result.success,true);

    assert.equal(result.previousSessionRevoked,true);

    assert.equal(
        Object.hasOwn(result,"sessionToken"),
        false
    );

    assert.match(
        result.binding,
        /^[a-f0-9]{64}$/
    );

    assert.equal(f.remoteCalls.length,2);
});

test("Disabled remote gateway returns not found",async()=>{

    const f=await fixture({enabled:false});

    const response=await f.request(

        SEND,

        f.intent
    );

    assert.equal(response.status,404);

    assert.equal(f.remoteCalls.length,0);
});