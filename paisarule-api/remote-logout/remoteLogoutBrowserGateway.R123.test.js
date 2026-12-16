"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");

const {

    randomUUID,

    createHash

}=require("node:crypto");

const ORIGIN="https://paisarule.com";

const SEND="/owner/auth/remote-logout/send";

const VERIFY="/owner/auth/remote-logout/verify";

const EVENTS="/owner/auth/session/events";

async function fixture(options={}){

    const {

        createRemoteLogoutBrowserGateway

    }=await import(

        "./remoteLogoutBrowserGateway.R123.mjs"
    );

    const calls=[];

    const sessionToken="c".repeat(64);

    const oldToken="d".repeat(64);

    const intent={

        intentId:randomUUID(),

        recoveryToken:"a".repeat(64)
    };

    const verification={

        ...intent,

        challengeId:randomUUID(),

        code:"012345"
    };

    const env={

        PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED:

            options.flag ?? "1",

        PAISARULE_REMOTE_LOGOUT_GATEWAY_SECRET_HEX:

            "b".repeat(64)
    };

    const handler=

        createRemoteLogoutBrowserGateway({

            enabled:options.enabled!==false,

            async existingFetch(){

                return new Response(

                    "LEGACY_ROUTE",

                    {status:200}
                );
            },

            async verifiedClientIp(){

                return "192.0.2.123";
            },

            async validateSession(){

                return options.sessionCheck || {

                    active:false,

                    definitivelyInvalid:true
                };
            },

            async fetchImpl(url,init){

                calls.push({url,init});

                if(options.failure){

                    return Response.json({

                        success:false,

                        status:"OTP_INVALID",

                        sessionToken,

                        internal:"private-error"

                    },{status:409});
                }

                if(url.endsWith(EVENTS)){

                    return new Response(

                        "event: session-ready\n"+
                        'data: {"type":"SESSION_STREAM_READY"}\n\n',

                        {

                            headers:{

                                "content-type":
                                    "text/event-stream"
                            }
                        }
                    );
                }

                if(url.endsWith(SEND)){

                    return Response.json({

                        success:true,

                        status:"OTP_SENT",

                        challengeId:
                            verification.challengeId,

                        expiresAt:
                            new Date(Date.now()+300000)
                                .toISOString(),

                        resendAfter:
                            new Date(Date.now()+60000)
                                .toISOString(),

                        code:"012345",

                        email:"private@gmail.com"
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

                    username:"testowner",

                    sessionToken,

                    expiresAt:

                        new Date(Date.now()+3600000)
                            .toISOString(),

                    ...options.replacement
                });
            }
        });

    async function request(

        route,

        payload,

        extraHeaders={}
    ){

        const stream=route===EVENTS;

        const headers=new Headers({

            origin:ORIGIN,

            "sec-fetch-site":"same-origin",

            "x-paisarule-browser-session":"1",

            "content-type":"application/json",

            ...extraHeaders
        });

        return handler(

            new Request(ORIGIN+route,{

                method:stream?"GET":"POST",

                headers,

                body:stream

                    ?undefined

                    :JSON.stringify(payload || {})
            }),

            env,

            {}
        );
    }

    const binding=createHash("sha256")

        .update(
            "PAISARULE_BROWSER_BINDING_V1:"+oldToken
        )

        .digest("hex");

    return {

        request,

        intent,

        verification,

        calls,

        oldToken,

        sessionToken,

        streamHeaders:{

            cookie:
                "__Host-paisarule_owner="+oldToken,

            accept:"text/event-stream",

            "x-paisarule-session-binding":binding
        }
    };
}

test("Signed browser OTP request exposes no private mail",async()=>{

    const f=await fixture();

    const response=await f.request(
        SEND,f.intent
    );

    assert.equal(response.status,200);

    const data=await response.json();

    assert.equal(data.status,"OTP_SENT");

    assert.equal(
        Object.hasOwn(data,"email"),
        false
    );

    assert.equal(
        Object.hasOwn(data,"code"),
        false
    );

    assert.equal(
        response.headers.get("set-cookie"),
        null
    );

    assert.equal(f.calls.length,1);
});

test("Verified handoff issues HttpOnly replacement cookie",async()=>{

    const f=await fixture();

    const response=await f.request(

        VERIFY,

        f.verification
    );

    assert.equal(response.status,200);

    const cookie=response.headers.get(
        "set-cookie"
    );

    assert.ok(

        cookie.startsWith(

            "__Host-paisarule_owner="+f.sessionToken
        )
    );

    for(const attribute of [

        "Path=/",

        "Secure",

        "HttpOnly",

        "SameSite=Strict"

    ]){

        assert.ok(cookie.includes(attribute));
    }

    assert.equal(

        cookie.includes("Domain="),

        false
    );

    const data=await response.json();

    assert.equal(

        Object.hasOwn(data,"sessionToken"),

        false
    );

    const expected=createHash("sha256")

        .update(

            "PAISARULE_BROWSER_BINDING_V1:"+
            f.sessionToken
        )

        .digest("hex");

    assert.equal(data.binding,expected);
});

test("Invalid OTP does not replace cookie",async()=>{

    const f=await fixture({failure:true});

    const response=await f.request(

        VERIFY,

        f.verification
    );

    assert.equal(response.status,409);

    assert.equal(
        response.headers.get("set-cookie"),
        null
    );

    assert.deepEqual(

        await response.json(),

        {

            success:false,

            status:"OTP_INVALID"
        }
    );
});

test("Expired replacement session rejected",async()=>{

    const f=await fixture({

        replacement:{

            expiresAt:
                new Date(Date.now()-1000)
                    .toISOString()
        }
    });

    const response=await f.request(

        VERIFY,

        f.verification
    );

    assert.equal(response.status,503);

    assert.equal(
        response.headers.get("set-cookie"),
        null
    );
});

test("Active browser account cannot be overwritten",async()=>{

    const f=await fixture({

        sessionCheck:{active:true}
    });

    const response=await f.request(

        VERIFY,

        f.verification,

        {cookie:f.streamHeaders.cookie}
    );

    assert.equal(response.status,409);

    assert.equal(f.calls.length,0);
});

test("Uncertain cookie authority fails closed",async()=>{

    const f=await fixture({

        sessionCheck:{active:false}
    });

    const response=await f.request(

        VERIFY,

        f.verification,

        {cookie:f.streamHeaders.cookie}
    );

    assert.equal(response.status,503);

    assert.equal(f.calls.length,0);
});

test("Cross-origin OTP request blocked",async()=>{

    const f=await fixture();

    const response=await f.request(

        SEND,

        f.intent,

        {origin:"https://example.invalid"}
    );

    assert.equal(response.status,403);

    assert.equal(f.calls.length,0);
});

test("Caller supplied Gmail blocked",async()=>{

    const f=await fixture();

    const response=await f.request(

        SEND,

        {

            ...f.intent,

            email:"another@gmail.com"
        }
    );

    assert.equal(response.status,400);

    assert.equal(f.calls.length,0);
});

test("Caller bearer identity blocked",async()=>{

    const f=await fixture();

    const response=await f.request(

        SEND,

        f.intent,

        {authorization:"Bearer "+"a".repeat(64)}
    );

    assert.equal(response.status,400);

    assert.equal(f.calls.length,0);
});

test("Duplicate session cookie denied",async()=>{

    const f=await fixture();

    const response=await f.request(

        EVENTS,

        null,

        {

            ...f.streamHeaders,

            cookie:f.streamHeaders.cookie+
                "; "+f.streamHeaders.cookie
        }
    );

    assert.equal(response.status,400);

    assert.equal(f.calls.length,0);
});

test("Authenticated browser SSE stream forwarded",async()=>{

    const f=await fixture();

    const response=await f.request(

        EVENTS,

        null,

        f.streamHeaders
    );

    assert.equal(response.status,200);

    assert.equal(

        response.headers.get("content-type"),

        "text/event-stream"
    );

    assert.ok(

        (await response.text())

            .includes("event: session-ready")
    );

    const upstreamHeaders=new Headers(

        f.calls[0].init.headers
    );

    assert.equal(

        upstreamHeaders.get("authorization"),

        "Bearer "+f.oldToken
    );

    assert.equal(

        upstreamHeaders.get("cookie"),

        null
    );
});

test("Missing browser SSE binding denied",async()=>{

    const f=await fixture();

    const response=await f.request(

        EVENTS,

        null,

        {

            ...f.streamHeaders,

            "x-paisarule-session-binding":
                "invalid"
        }
    );

    assert.equal(response.status,409);

    assert.equal(f.calls.length,0);
});

test("Browser SSE requires actual session cookie",async()=>{

    const f=await fixture();

    const response=await f.request(

        EVENTS,

        null,

        {accept:"text/event-stream"}
    );

    assert.equal(response.status,401);

    assert.equal(f.calls.length,0);
});

test("Disabled gateway never invokes upstream",async()=>{

    const f=await fixture({enabled:false});

    const response=await f.request(

        SEND,

        f.intent
    );

    assert.equal(response.status,404);

    assert.equal(f.calls.length,0);
});

test("Missing release permission disables gateway",async()=>{

    const f=await fixture({flag:"0"});

    const response=await f.request(

        SEND,

        f.intent
    );

    assert.equal(response.status,404);

    assert.equal(f.calls.length,0);
});

test("Existing non-recovery routes are untouched",async()=>{

    const f=await fixture();

    const response=await f.request(

        "/owner/auth/login",

        {}
    );

    assert.equal(

        await response.text(),

        "LEGACY_ROUTE"
    );

    assert.equal(f.calls.length,0);
});