"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");

const {
    randomUUID,
    randomBytes
}=require("node:crypto");

const token=()=>randomBytes(32).toString("hex");

async function fixture(options={}){

    const {
        createNativeRemoteLogoutTransport
    }=await import(
        "../../paisarule-native/worker/nativeRemoteLogout.R129.mjs"
    );

    const calls=[];

    const intent={
        intentId:randomUUID(),
        recoveryToken:token()
    };

    const challengeId=randomUUID();

    const sessionToken=token();

    const env={
        PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED:
            options.flag ?? "1",

        PAISARULE_REMOTE_LOGOUT_GATEWAY_SECRET_HEX:
            token()
    };

    const transport=createNativeRemoteLogoutTransport({

        enabled:options.enabled!==false,

        async authenticateIngress(){

            return {
                trustedIngress:
                    options.trusted!==false,

                verifiedClientIp:"192.0.2.129"
            };
        },

        async fetchImpl(url,init){

            calls.push({url,init});

            assert.equal(
                new URL(url).origin,
                "https://api.paisarule.com"
            );

            const headers=new Headers(init.headers);

            assert.equal(
                headers.has("cookie"),
                false
            );

            if(url.endsWith("/events")){

                assert.equal(
                    headers.get("authorization"),
                    "Bearer "+sessionToken
                );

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

            const data=JSON.parse(
                new TextDecoder().decode(init.body)
            );

            assert.equal(
                data.intentId,
                intent.intentId
            );

            assert.equal(
                data.recoveryToken,
                intent.recoveryToken
            );

            if(url.endsWith("/send")){

                return Response.json({

                    success:true,
                    status:"OTP_SENT",
                    challengeId,

                    expiresAt:
                        new Date(Date.now()+300000)
                            .toISOString(),

                    resendAfter:
                        new Date(Date.now()+60000)
                            .toISOString(),

                    email:"private@gmail.com",

                    code:"012345"
                });
            }

            if(data.code!=="012345"){

                return Response.json({

                    success:false,
                    status:"OTP_INVALID",

                    sessionToken

                },{status:409});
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

    const request=new Request(
        "https://native-api.paisarule.com/native/v1"
    );

    function execute(operation,payload){

        return transport.execute({

            operation,
            request,
            env,
            payload,
            sessionToken
        });
    }

    return {
        transport,
        execute,
        env,
        calls,
        intent,
        challengeId,
        sessionToken
    };
}

for(const platform of [
    "WINDOWS_EXE",
    "ANDROID_APK"
]){

    test(platform+" masked Gmail recovery",async()=>{

        const f=await fixture();

        const result=f.transport.conflict({

            success:false,
            status:"ALREADY_LOGGED_IN",
            recoveryAvailable:true,

            ...f.intent,

            maskedEmail:"durxxx171@gmail.com",

            recoveryExpiresAt:
                new Date(Date.now()+600000)
                    .toISOString(),

            email:"private@gmail.com",

            device:{
                deviceName:"Test Device",
                platform
            }

        },f.env);

        assert.equal(
            result.recoveryAvailable,true
        );

        assert.equal(
            result.maskedEmail,
            "durxxx171@gmail.com"
        );

        assert.equal(
            Object.hasOwn(result,"email"),
            false
        );

        const sent=await f.execute(
            "SEND",f.intent
        );

        assert.equal(sent.httpStatus,200);

        assert.equal(
            Object.hasOwn(sent.body,"email"),
            false
        );

        assert.equal(
            Object.hasOwn(sent.body,"code"),
            false
        );

        const verified=await f.execute("VERIFY",{

            ...f.intent,
            challengeId:f.challengeId,
            code:"012345"
        });

        assert.equal(verified.httpStatus,200);

        assert.equal(
            verified.privateReplacement.sessionToken,
            f.sessionToken
        );

        assert.equal(
            Object.hasOwn(verified,"body"),
            false
        );
    });
}

test("Wrong OTP exposes no session token",async()=>{

    const f=await fixture();

    const result=await f.execute("VERIFY",{

        ...f.intent,
        challengeId:f.challengeId,
        code:"999999"
    });

    assert.equal(result.httpStatus,409);

    assert.deepEqual(result.body,{

        success:false,
        status:"OTP_INVALID"
    });

    assert.equal(
        Object.hasOwn(result,"privateReplacement"),
        false
    );
});

test("Caller supplied recipient blocked",async()=>{

    const f=await fixture();

    const result=await f.execute("SEND",{

        ...f.intent,
        email:"another@gmail.com"
    });

    assert.equal(result.httpStatus,400);
    assert.equal(f.calls.length,0);
});

test("Untrusted native ingress denied",async()=>{

    const f=await fixture({trusted:false});

    const result=await f.execute(
        "SEND",f.intent
    );

    assert.equal(result.httpStatus,403);
    assert.equal(f.calls.length,0);
});

test("Disabled transport never reaches upstream",async()=>{

    const f=await fixture({enabled:false});

    const result=await f.execute(
        "SEND",f.intent
    );

    assert.equal(result.httpStatus,404);
    assert.equal(f.calls.length,0);
});

test("Disabled release flag blocks native recovery",async()=>{

    const f=await fixture({flag:"0"});

    const result=await f.execute(
        "SEND",f.intent
    );

    assert.equal(result.httpStatus,404);
    assert.equal(f.calls.length,0);
});

test("Unconfirmed revocation cannot issue replacement",async()=>{

    const f=await fixture({

        replacement:{
            previousSessionRevoked:false
        }
    });

    const result=await f.execute("VERIFY",{

        ...f.intent,
        challengeId:f.challengeId,
        code:"012345"
    });

    assert.equal(result.httpStatus,503);

    assert.equal(
        Object.hasOwn(result,"privateReplacement"),
        false
    );
});

test("Expired replacement denied",async()=>{

    const f=await fixture({

        replacement:{
            expiresAt:
                new Date(Date.now()-1000)
                    .toISOString()
        }
    });

    const result=await f.execute("VERIFY",{

        ...f.intent,
        challengeId:f.challengeId,
        code:"012345"
    });

    assert.equal(result.httpStatus,503);
});

test("Native SSE uses private bearer authority",async()=>{

    const f=await fixture();

    const result=await f.execute("EVENTS");

    assert.equal(result.httpStatus,200);

    const response=new Response(result.stream);

    assert.ok(

        (await response.text())
            .includes("SESSION_STREAM_READY")
    );

    assert.equal(f.calls.length,1);
});

test("Malformed operation rejected",async()=>{

    const f=await fixture();

    const result=await f.execute("UNKNOWN");

    assert.equal(result.httpStatus,400);
    assert.equal(f.calls.length,0);
});

test("Expired recovery intent hidden from native client",async()=>{

    const f=await fixture();

    const result=f.transport.conflict({

        success:false,
        status:"ALREADY_LOGGED_IN",
        recoveryAvailable:true,

        ...f.intent,

        maskedEmail:"durxxx171@gmail.com",

        recoveryExpiresAt:
            new Date(Date.now()-1000)
                .toISOString()

    },f.env);

    assert.equal(
        result.recoveryAvailable,false
    );

    assert.equal(
        Object.hasOwn(result,"recoveryToken"),
        false
    );
});